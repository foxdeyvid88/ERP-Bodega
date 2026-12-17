-- Bodega · backend seguro
-- Toda la lógica de negocio vive aquí. El cliente NO escribe en las tablas: solo llama a funciones (RPC)
-- que validan sesión, rol, bodega, precios, stock, deuda y caja en el servidor.
--
-- Modelo de acceso:
--   1. El dueño inicia sesión con Supabase Auth en el dispositivo (JWT, rol `authenticated`).
--   2. Cada persona del equipo entra con PIN: `ingresar_con_clave` verifica el PIN en el servidor (bcrypt),
--      con bloqueo tras 5 intentos fallidos, y devuelve un token de turno aleatorio (solo se guarda su hash).
--   3. Cada RPC recibe ese token, y de él deduce quién es, su rol y a qué bodegas puede entrar.
--      Nada de eso se acepta desde el cliente. Los precios y el total de una venta se leen de la base.
-- Lectura: RLS por empresa. Escritura directa: revocada para `anon` y `authenticated`.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ───────── 1. Quitar escrituras directas, triggers y PIN del cliente ─────────
drop trigger if exists sale_items_stock on public.ventas_detalle;
drop trigger if exists stock_movements_apply on public.movimientos_stock;
drop trigger if exists fiado_debt on public.movimientos_fiado;
drop trigger if exists sales_void on public.ventas;
drop function if exists public.disparador_stock_venta();
drop function if exists public.disparador_movimiento_stock();
drop function if exists public.disparador_deuda_fiado();
drop function if exists public.disparador_anular_venta();
drop function if exists public.crear_empresa(text, uuid, text, text);

do $$
declare t text;
begin
  foreach t in array array['bodegas','equipo','productos','clientes','turnos_caja','ventas','ventas_detalle','movimientos_fiado','movimientos_caja','movimientos_stock']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_company', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.mi_empresa_id())', t || '_select', t);
  end loop;
end $$;
drop policy if exists companies_upd on public.empresas;

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke select on all tables in schema public from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- El hash del PIN sale de la tabla visible y pasa a una tabla privada.
alter table public.equipo drop column if exists pin_hash, drop column if exists pin_salt;

create table private.pines_equipo (
  staff_id uuid primary key references public.equipo(id) on delete cascade,
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz
);

create table private.sesiones_equipo (
  token_hash text primary key,
  staff_id uuid not null references public.equipo(id) on delete cascade,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid references public.bodegas(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on private.sesiones_equipo (staff_id);

-- ───────── 2. Ayudantes internos (no expuestos por la API) ─────────
create type private.ctx as (staff_id uuid, company_id uuid, role text, name text, staff_store uuid);

create or replace function private.session_ctx(p_token text) returns private.ctx
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r private.ctx;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select s.id, s.company_id, s.role, s.name, s.store_id into r
    from private.sesiones_equipo ss
    join public.equipo s on s.id = ss.staff_id and s.active
    join public.perfiles p on p.company_id = ss.company_id and p.user_id = auth.uid()
   where ss.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and ss.expires_at > now();
  if r.staff_id is null then raise exception 'sesion_invalida'; end if;
  return r;
end $$;

create or replace function private.is_boss(c private.ctx) returns boolean language sql immutable as $$
  select c.role in ('owner', 'admin')
$$;

create or replace function private.need_boss(c private.ctx) returns void language plpgsql as $$
begin if c.role not in ('owner', 'admin') then raise exception 'sin_permiso'; end if; end $$;

-- ¿Puede esta persona operar en esta bodega? (la bodega debe ser de su empresa)
create or replace function private.check_store(c private.ctx, p_store uuid) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from public.bodegas where id = p_store and company_id = c.company_id and active) then
    raise exception 'bodega_invalida';
  end if;
  if c.role = 'cashier' and c.staff_store is not null and c.staff_store <> p_store then
    raise exception 'sin_permiso';
  end if;
end $$;

create or replace function private.open_shift_id(p_store uuid) returns uuid language sql stable as $$
  select id from public.turnos_caja where store_id = p_store and closed_at is null order by opened_at desc limit 1
$$;

create or replace function private.check_pin_format(p_pin text) returns void language plpgsql as $$
begin if p_pin is null or p_pin !~ '^[0-9]{4,6}$' then raise exception 'pin_invalido'; end if; end $$;

create or replace function private.clean_text(p text, p_max int, p_required boolean default true) returns text
language plpgsql immutable as $$
declare v text := btrim(coalesce(p, ''));
begin
  if p_required and v = '' then raise exception 'dato_invalido'; end if;
  return left(v, p_max);
end $$;

-- ───────── 3. Alta de empresa y acceso por PIN ─────────
create or replace function public.crear_empresa(
  p_company text, p_store_id uuid, p_store text, p_comuna text, p_owner_name text, p_owner_pin text
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_company uuid; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select company_id into v_company from public.perfiles where user_id = auth.uid();
  if v_company is not null then
    return jsonb_build_object('company_id', v_company, 'existing', true);
  end if;
  perform private.check_pin_format(p_owner_pin);
  insert into public.empresas(name) values (private.clean_text(p_company, 80)) returning id into v_company;
  insert into public.perfiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.bodegas(id, company_id, name, comuna)
    values (p_store_id, v_company, private.clean_text(p_store, 80), private.clean_text(p_comuna, 60, false));
  insert into public.equipo(id, company_id, store_id, name, role)
    values (gen_random_uuid(), v_company, null, private.clean_text(p_owner_name, 60), 'owner') returning id into v_owner;
  insert into private.pines_equipo(staff_id, pin_hash) values (v_owner, crypt(p_owner_pin, gen_salt('bf', 10)));
  return jsonb_build_object('company_id', v_company, 'owner_id', v_owner);
end $$;

create or replace function public.ingresar_con_clave(p_staff_id uuid, p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.mi_empresa_id();
  s public.equipo; pin private.pines_equipo; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  select * into s from public.equipo where id = p_staff_id and company_id = v_company and active;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'pin_incorrecto'); end if;
  select * into pin from private.pines_equipo where staff_id = s.id for update;
  if pin.locked_until is not null and pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', pin.locked_until);
  end if;
  if pin.pin_hash is null or crypt(coalesce(p_pin, ''), pin.pin_hash) <> pin.pin_hash then
    update private.pines_equipo
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where staff_id = s.id;
    return jsonb_build_object('ok', false, 'error', case when pin.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - pin.failed));
  end if;
  update private.pines_equipo set failed = 0, locked_until = null where staff_id = s.id;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.bodegas where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.bodegas where id = v_store and company_id = v_company and active) then
    v_store := null;
  end if;

  delete from private.sesiones_equipo where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.sesiones_equipo(token_hash, staff_id, company_id, store_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

create or replace function public.cerrar_sesion_equipo(p_token text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  delete from private.sesiones_equipo
   where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and company_id = public.mi_empresa_id();
end $$;

-- ───────── 4. Equipo y bodegas ─────────
create or replace function public.guardar_integrante(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.equipo;
begin
  perform private.need_boss(c);
  if p_role not in ('admin', 'cashier', 'owner') then raise exception 'dato_invalido'; end if;
  if p_store_id is not null then
    if not exists (select 1 from public.bodegas where id = p_store_id and company_id = c.company_id) then raise exception 'bodega_invalida'; end if;
  end if;
  select * into ex from public.equipo where id = p_id and company_id = c.company_id;
  if ex.id is null then
    if p_role = 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
    perform private.check_pin_format(p_pin);
    insert into public.equipo(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.pines_equipo(staff_id, pin_hash) values (p_id, crypt(p_pin, gen_salt('bf', 10)));
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if; -- el rol no se cambia después de crear
    update public.equipo set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      perform private.check_pin_format(p_pin);
      insert into private.pines_equipo(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
      delete from private.sesiones_equipo where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

create or replace function public.desactivar_integrante(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.equipo;
begin
  perform private.need_boss(c);
  select * into ex from public.equipo where id = p_id and company_id = c.company_id;
  if ex.id is null then raise exception 'no_existe'; end if;
  if ex.role = 'owner' or ex.id = c.staff_id then raise exception 'sin_permiso'; end if;
  if ex.role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
  update public.equipo set active = false where id = ex.id;
  delete from private.sesiones_equipo where staff_id = ex.id;
end $$;

create or replace function public.agregar_bodega(p_token text, p_id uuid, p_name text, p_comuna text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  if c.role <> 'owner' then raise exception 'sin_permiso'; end if;
  insert into public.bodegas(id, company_id, name, comuna)
    values (p_id, c.company_id, private.clean_text(p_name, 80), private.clean_text(p_comuna, 60, false))
    on conflict (id) do nothing;
end $$;

-- ───────── 5. Productos e inventario ─────────
create or replace function public.guardar_producto(
  p_token text, p_id uuid, p_store_id uuid, p_name text, p_unit text, p_barcode text,
  p_price int, p_cost int, p_min_stock numeric, p_icon text, p_active boolean, p_initial_stock numeric default 0
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.productos; v_barcode text := nullif(btrim(coalesce(p_barcode, '')), '');
begin
  perform private.need_boss(c);
  if p_price is null or p_price < 0 or p_price > 10000000 or coalesce(p_cost, 0) < 0 or coalesce(p_cost, 0) > 10000000 then
    raise exception 'dato_invalido';
  end if;
  select * into ex from public.productos where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.productos(id, company_id, store_id, name, unit, barcode, price, cost, stock, min_stock, icon, active)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_unit, 12, false), v_barcode,
              p_price, coalesce(p_cost, 0), greatest(coalesce(p_initial_stock, 0), 0), greatest(coalesce(p_min_stock, 0), 0),
              private.clean_text(coalesce(p_icon, 'generico'), 20), coalesce(p_active, true));
  else
    perform private.check_store(c, ex.store_id);
    -- el stock no se toca aquí: solo cambia con ventas e ingresos
    update public.productos set name = private.clean_text(p_name, 80), unit = private.clean_text(p_unit, 12, false), barcode = v_barcode,
           price = p_price, cost = coalesce(p_cost, 0), min_stock = greatest(coalesce(p_min_stock, 0), 0),
           icon = private.clean_text(coalesce(p_icon, ex.icon), 20), active = coalesce(p_active, ex.active)
     where id = ex.id;
  end if;
end $$;

create or replace function public.ingresar_stock(p_token text, p_id uuid, p_product_id uuid, p_qty numeric, p_cost int, p_note text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); pr public.productos;
begin
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'dato_invalido'; end if;
  select * into pr from public.productos where id = p_product_id and company_id = c.company_id for update;
  if pr.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, pr.store_id);
  insert into public.movimientos_stock(id, company_id, store_id, product_id, delta, reason, note, staff_name)
    values (p_id, c.company_id, pr.store_id, pr.id, p_qty, 'ingreso', private.clean_text(p_note, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if; -- ya aplicado (reintento)
  update public.productos set stock = stock + p_qty, cost = case when coalesce(p_cost, 0) > 0 then p_cost else cost end where id = pr.id;
end $$;

-- ───────── 6. Clientes y fiado ─────────
create or replace function public.guardar_cliente(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.clientes;
begin
  select * into ex from public.clientes where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.clientes(id, company_id, store_id, name, phone) values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false));
  else
    perform private.check_store(c, ex.store_id);
    update public.clientes set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end
     where id = ex.id;
  end if;
end $$;

create or replace function public.marcar_aviso(p_token text, p_customer_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.clientes;
begin
  select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  update public.clientes set last_notice_at = now() where id = cu.id;
end $$;

create or replace function public.registrar_fiado(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_detail text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.clientes;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'dato_invalido'; end if;
  select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id and active for update;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  insert into public.movimientos_fiado(id, company_id, store_id, customer_id, shift_id, type, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'fiado', p_amount, private.clean_text(p_detail, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.clientes set debt = debt + p_amount where id = cu.id;
end $$;

create or replace function public.registrar_abono(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_method text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.clientes; v_amount int;
begin
  if p_amount is null or p_amount <= 0 or p_method not in ('efectivo', 'transferencia', 'tarjeta') then raise exception 'dato_invalido'; end if;
  select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id for update;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  v_amount := least(p_amount, cu.debt); -- nunca se abona más de lo que se debe
  if v_amount <= 0 then return; end if;
  insert into public.movimientos_fiado(id, company_id, store_id, customer_id, shift_id, type, method, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'abono', p_method, v_amount, 'Abono en ' || p_method, c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.clientes set debt = debt - v_amount where id = cu.id;
end $$;

-- ───────── 7. Ventas ─────────
-- El cliente envía solo qué producto y cuántos. Precio, costo, nombre, total y stock salen de la base.
create or replace function public.crear_venta(
  p_token text, p_id uuid, p_store_id uuid, p_items jsonb, p_method text,
  p_cash_received int default null, p_customer_id uuid default null, p_created_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c private.ctx := private.session_ctx(p_token); v_shift uuid; v_total numeric := 0; v_at timestamptz;
  cu public.clientes; r record; v_n int;
begin
  if exists (select 1 from public.ventas where id = p_id) then
    if not exists (select 1 from public.ventas where id = p_id and company_id = c.company_id) then raise exception 'id_en_uso'; end if;
    return jsonb_build_object('id', p_id, 'duplicate', true); -- reintento de una venta ya registrada
  end if;
  perform private.check_store(c, p_store_id);
  if p_method not in ('efectivo', 'tarjeta', 'transferencia', 'fiado') then raise exception 'dato_invalido'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'carrito_invalido'; end if;
  v_shift := private.open_shift_id(p_store_id);
  if v_shift is null then raise exception 'caja_cerrada'; end if;
  v_at := least(now(), greatest(coalesce(p_created_at, now()), now() - interval '3 days'));

  create temp table _lines on commit drop as
    select (i->>'product_id')::uuid as product_id, sum((i->>'qty')::numeric) as qty
      from jsonb_array_elements(p_items) i group by 1;
  if exists (select 1 from _lines where qty is null or qty <= 0 or qty > 10000) then raise exception 'carrito_invalido'; end if;
  select count(*) into v_n from _lines l join public.productos p on p.id = l.product_id and p.company_id = c.company_id and p.store_id = p_store_id;
  if v_n <> (select count(*) from _lines) then raise exception 'producto_invalido'; end if;
  select coalesce(sum(round(p.price * l.qty)), 0) into v_total from _lines l join public.productos p on p.id = l.product_id;
  if p_method = 'efectivo' and p_cash_received is not null and p_cash_received < v_total then raise exception 'efectivo_insuficiente'; end if;

  if p_method = 'fiado' then
    select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id and store_id = p_store_id and active for update;
    if cu.id is null then raise exception 'cliente_invalido'; end if;
  end if;

  insert into public.ventas(id, company_id, store_id, shift_id, staff_id, staff_name, customer_id, method, total, cash_received, created_at)
    values (p_id, c.company_id, p_store_id, v_shift, c.staff_id, c.name, case when p_method = 'fiado' then cu.id end,
            p_method, v_total, case when p_method = 'efectivo' then p_cash_received end, v_at);
  insert into public.ventas_detalle(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, p.id, p.name, l.qty, p.price, p.cost
      from _lines l join public.productos p on p.id = l.product_id;
  -- Stock: una venta en el mostrador ya ocurrió, así que puede dejar el stock en negativo (señal de que falta ingresar mercadería).
  for r in select product_id, qty from _lines loop
    update public.productos set stock = stock - r.qty where id = r.product_id;
  end loop;
  if p_method = 'fiado' then
    insert into public.movimientos_fiado(id, company_id, store_id, customer_id, sale_id, shift_id, type, amount, detail, staff_name, created_at)
      values (gen_random_uuid(), c.company_id, p_store_id, cu.id, p_id, v_shift, 'fiado', v_total,
              (select left(string_agg(name, ', '), 200) from public.ventas_detalle where sale_id = p_id), c.name, v_at);
    update public.clientes set debt = debt + v_total where id = cu.id;
  end if;
  drop table _lines;
  return jsonb_build_object('id', p_id, 'total', v_total);
end $$;

create or replace function public.anular_venta(p_token text, p_sale_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); s public.ventas;
begin
  select * into s from public.ventas where id = p_sale_id and company_id = c.company_id for update;
  if s.id is null then raise exception 'no_existe'; end if;
  if s.voided then return; end if;
  perform private.check_store(c, s.store_id);
  -- Solo el dueño/admin anula cualquier venta; un cajero solo las suyas y con la caja aún abierta.
  if not private.is_boss(c) then
    if s.staff_id is distinct from c.staff_id or s.shift_id is null
       or not exists (select 1 from public.turnos_caja where id = s.shift_id and closed_at is null) then
      raise exception 'sin_permiso';
    end if;
  end if;
  update public.productos p set stock = p.stock + i.qty from public.ventas_detalle i where i.sale_id = s.id and i.product_id = p.id;
  if s.method = 'fiado' and s.customer_id is not null then
    update public.clientes set debt = debt - s.total where id = s.customer_id;
    delete from public.movimientos_fiado where sale_id = s.id;
  end if;
  update public.ventas set voided = true where id = s.id;
end $$;

-- ───────── 8. Caja ─────────
create or replace function public.abrir_turno(p_token text, p_id uuid, p_store_id uuid, p_opening_cash int) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  if exists (select 1 from public.turnos_caja where id = p_id) then return; end if;
  perform private.check_store(c, p_store_id);
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash > 100000000 then raise exception 'dato_invalido'; end if;
  perform pg_advisory_xact_lock(hashtext(p_store_id::text));
  if private.open_shift_id(p_store_id) is not null then raise exception 'caja_ya_abierta'; end if;
  insert into public.turnos_caja(id, company_id, store_id, staff_id, staff_name, opening_cash) values (p_id, c.company_id, p_store_id, c.staff_id, c.name, p_opening_cash);
end $$;

create or replace function public.registrar_movimiento_caja(p_token text, p_id uuid, p_shift_id uuid, p_type text, p_amount int, p_note text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); sh public.turnos_caja;
begin
  if p_type not in ('retiro', 'gasto', 'ingreso') or p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'dato_invalido'; end if;
  select * into sh from public.turnos_caja where id = p_shift_id and company_id = c.company_id;
  if sh.id is null then raise exception 'no_existe'; end if;
  if sh.closed_at is not null then raise exception 'caja_cerrada'; end if;
  perform private.check_store(c, sh.store_id);
  insert into public.movimientos_caja(id, company_id, store_id, shift_id, type, amount, note, staff_name)
    values (p_id, c.company_id, sh.store_id, sh.id, p_type, p_amount, private.clean_text(p_note, 200, false), c.name) on conflict (id) do nothing;
end $$;

-- El efectivo esperado lo calcula el servidor: apertura + ventas en efectivo + abonos en efectivo + ingresos − retiros − gastos.
create or replace function public.cerrar_turno(p_token text, p_shift_id uuid, p_counted int, p_note text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); sh public.turnos_caja; v_expected int;
begin
  if p_counted is null or p_counted < 0 then raise exception 'dato_invalido'; end if;
  select * into sh from public.turnos_caja where id = p_shift_id and company_id = c.company_id for update;
  if sh.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, sh.store_id);
  if sh.closed_at is not null then return jsonb_build_object('expected', sh.expected_cash, 'duplicate', true); end if;
  select sh.opening_cash
         + coalesce((select sum(total) from public.ventas where shift_id = sh.id and not voided and method = 'efectivo'), 0)
         + coalesce((select sum(amount) from public.movimientos_fiado where shift_id = sh.id and type = 'abono' and method = 'efectivo'), 0)
         + coalesce((select sum(case type when 'ingreso' then amount else -amount end) from public.movimientos_caja where shift_id = sh.id), 0)
    into v_expected;
  update public.turnos_caja set closed_at = now(), expected_cash = v_expected, counted_cash = p_counted, note = private.clean_text(p_note, 300, false) where id = sh.id;
  return jsonb_build_object('expected', v_expected, 'difference', p_counted - v_expected);
end $$;

-- ───────── 9. Permisos de ejecución ─────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('crear_empresa','ingresar_con_clave','cerrar_sesion_equipo','guardar_integrante','desactivar_integrante','agregar_bodega',
              'guardar_producto','ingresar_stock','guardar_cliente','marcar_aviso','registrar_fiado','registrar_abono','crear_venta','anular_venta','abrir_turno','registrar_movimiento_caja','cerrar_turno')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
