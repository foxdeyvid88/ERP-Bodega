-- SYNTECH Bodega · instalación completa (migraciones 0001 a 0007 en orden).
-- Pégalo entero en Supabase → SQL Editor → Run, en un proyecto NUEVO y vacío.

-- ═════════ 0001_init.sql ═════════
-- Bodega · esquema inicial
-- Multi-empresa: cada fila lleva company_id y RLS solo deja ver la empresa del usuario autenticado (dueño).
-- Los cajeros NO son usuarios de Supabase Auth: se identifican con PIN dentro de la app (tabla staff),
-- en un dispositivo que ya inició sesión con la cuenta del dueño.
-- Los ids los genera el cliente (uuid) para poder vender sin internet y sincronizar después (idempotente).

create extension if not exists pgcrypto;

-- ───────── Tablas ─────────
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.stores (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  comuna text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.staff (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid references public.stores(id) on delete set null, -- null = todas las bodegas
  name text not null,
  role text not null check (role in ('owner','admin','cashier')),
  pin_hash text not null,
  pin_salt text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.products (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  unit text not null default 'unid.',
  barcode text,
  price integer not null check (price >= 0),
  cost integer not null default 0 check (cost >= 0),
  stock numeric(12,3) not null default 0,
  min_stock numeric(12,3) not null default 0,
  icon text not null default 'generico',
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.products (store_id);
create unique index products_barcode_uq on public.products (store_id, barcode) where barcode is not null and barcode <> '';

create table public.customers (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null,
  phone text not null default '',
  debt integer not null default 0,
  last_notice_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.customers (store_id);

create table public.shifts (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  staff_id uuid references public.staff(id) on delete set null,
  staff_name text not null default '',
  opening_cash integer not null default 0,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  expected_cash integer,
  counted_cash integer,
  note text not null default ''
);
create index on public.shifts (store_id, opened_at desc);

create table public.sales (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  shift_id uuid references public.shifts(id) on delete set null,
  staff_id uuid references public.staff(id) on delete set null,
  staff_name text not null default '',
  customer_id uuid references public.customers(id) on delete set null,
  method text not null check (method in ('efectivo','tarjeta','transferencia','fiado')),
  total integer not null check (total >= 0),
  cash_received integer,
  voided boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.sales (store_id, created_at desc);

create table public.sale_items (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null,
  qty numeric(12,3) not null check (qty > 0),
  price integer not null,
  cost integer not null default 0
);
create index on public.sale_items (sale_id);

create table public.fiado_movements (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  customer_id uuid not null references public.customers(id) on delete cascade,
  sale_id uuid references public.sales(id) on delete cascade,
  shift_id uuid references public.shifts(id) on delete set null,
  type text not null check (type in ('fiado','abono')),
  method text, -- método del abono: efectivo | transferencia | tarjeta
  amount integer not null check (amount > 0),
  detail text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);
create index on public.fiado_movements (customer_id, created_at desc);

create table public.cash_movements (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  shift_id uuid not null references public.shifts(id) on delete cascade,
  type text not null check (type in ('retiro','gasto','ingreso')),
  amount integer not null check (amount > 0),
  note text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.stock_movements (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  delta numeric(12,3) not null,
  reason text not null default 'ingreso', -- ingreso | ajuste
  note text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);

-- ───────── Seguridad (RLS) ─────────
create or replace function public.my_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where user_id = auth.uid()
$$;
revoke all on function public.my_company_id() from public, anon;
grant execute on function public.my_company_id() to authenticated;

alter table public.companies enable row level security;
alter table public.profiles enable row level security;
create policy companies_own on public.companies for select to authenticated using (id = public.my_company_id());
create policy companies_upd on public.companies for update to authenticated using (id = public.my_company_id()) with check (id = public.my_company_id());
create policy profiles_own on public.profiles for select to authenticated using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['stores','staff','products','customers','shifts','sales','sale_items','fiado_movements','cash_movements','stock_movements']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (company_id = public.my_company_id()) with check (company_id = public.my_company_id())', t || '_company', t);
  end loop;
end $$;

-- ───────── Alta de empresa (primer inicio de sesión del dueño) ─────────
create or replace function public.create_company(p_company text, p_store_id uuid, p_store text, p_comuna text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  if exists (select 1 from public.profiles where user_id = auth.uid()) then
    return (select company_id from public.profiles where user_id = auth.uid());
  end if;
  insert into public.companies(name) values (p_company) returning id into v_company;
  insert into public.profiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.stores(id, company_id, name, comuna) values (p_store_id, v_company, p_store, coalesce(p_comuna, ''));
  return v_company;
end $$;
revoke all on function public.create_company(text, uuid, text, text) from public, anon;
grant execute on function public.create_company(text, uuid, text, text) to authenticated;

-- ───────── Efectos automáticos (stock y deuda), idempotentes porque el cliente inserta con on conflict do nothing ─────────
create or replace function public.tg_sale_item_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null then
    update public.products set stock = stock - new.qty where id = new.product_id and company_id = new.company_id;
  end if;
  return new;
end $$;
create trigger sale_items_stock after insert on public.sale_items for each row execute function public.tg_sale_item_stock();

create or replace function public.tg_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.products set stock = stock + new.delta where id = new.product_id and company_id = new.company_id;
  return new;
end $$;
create trigger stock_movements_apply after insert on public.stock_movements for each row execute function public.tg_stock_movement();

create or replace function public.tg_fiado_debt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.customers
     set debt = debt + case when new.type = 'fiado' then new.amount else -new.amount end
   where id = new.customer_id and company_id = new.company_id;
  return new;
end $$;
create trigger fiado_debt after insert on public.fiado_movements for each row execute function public.tg_fiado_debt();

-- Deshacer venta: devuelve stock y deshace el fiado asociado.
create or replace function public.tg_sale_void() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.voided and not old.voided then
    update public.products p set stock = p.stock + i.qty
      from public.sale_items i where i.sale_id = new.id and i.product_id = p.id and p.company_id = new.company_id;
    if new.method = 'fiado' and new.customer_id is not null then
      update public.customers set debt = debt - new.total where id = new.customer_id and company_id = new.company_id;
      delete from public.fiado_movements where sale_id = new.id; -- el trigger de deuda solo corre en insert
    end if;
  end if;
  return new;
end $$;
create trigger sales_void after update of voided on public.sales for each row execute function public.tg_sale_void();

-- ═════════ 0002_secure_backend.sql ═════════
-- Bodega · backend seguro
-- Toda la lógica de negocio vive aquí. El cliente NO escribe en las tablas: solo llama a funciones (RPC)
-- que validan sesión, rol, bodega, precios, stock, deuda y caja en el servidor.
--
-- Modelo de acceso:
--   1. El dueño inicia sesión con Supabase Auth en el dispositivo (JWT, rol `authenticated`).
--   2. Cada persona del equipo entra con PIN: `staff_login` verifica el PIN en el servidor (bcrypt),
--      con bloqueo tras 5 intentos fallidos, y devuelve un token de turno aleatorio (solo se guarda su hash).
--   3. Cada RPC recibe ese token, y de él deduce quién es, su rol y a qué bodegas puede entrar.
--      Nada de eso se acepta desde el cliente. Los precios y el total de una venta se leen de la base.
-- Lectura: RLS por empresa. Escritura directa: revocada para `anon` y `authenticated`.

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- ───────── 1. Quitar escrituras directas, triggers y PIN del cliente ─────────
drop trigger if exists sale_items_stock on public.sale_items;
drop trigger if exists stock_movements_apply on public.stock_movements;
drop trigger if exists fiado_debt on public.fiado_movements;
drop trigger if exists sales_void on public.sales;
drop function if exists public.tg_sale_item_stock();
drop function if exists public.tg_stock_movement();
drop function if exists public.tg_fiado_debt();
drop function if exists public.tg_sale_void();
drop function if exists public.create_company(text, uuid, text, text);

do $$
declare t text;
begin
  foreach t in array array['stores','staff','products','customers','shifts','sales','sale_items','fiado_movements','cash_movements','stock_movements']
  loop
    execute format('drop policy if exists %I on public.%I', t || '_company', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.my_company_id())', t || '_select', t);
  end loop;
end $$;
drop policy if exists companies_upd on public.companies;

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke select on all tables in schema public from anon;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- El hash del PIN sale de la tabla visible y pasa a una tabla privada.
alter table public.staff drop column if exists pin_hash, drop column if exists pin_salt;

create table private.staff_pins (
  staff_id uuid primary key references public.staff(id) on delete cascade,
  pin_hash text not null,
  failed int not null default 0,
  locked_until timestamptz
);

create table private.staff_sessions (
  token_hash text primary key,
  staff_id uuid not null references public.staff(id) on delete cascade,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid references public.stores(id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index on private.staff_sessions (staff_id);

-- ───────── 2. Ayudantes internos (no expuestos por la API) ─────────
create type private.ctx as (staff_id uuid, company_id uuid, role text, name text, staff_store uuid);

create or replace function private.session_ctx(p_token text) returns private.ctx
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r private.ctx;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select s.id, s.company_id, s.role, s.name, s.store_id into r
    from private.staff_sessions ss
    join public.staff s on s.id = ss.staff_id and s.active
    join public.profiles p on p.company_id = ss.company_id and p.user_id = auth.uid()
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
  if not exists (select 1 from public.stores where id = p_store and company_id = c.company_id and active) then
    raise exception 'bodega_invalida';
  end if;
  if c.role = 'cashier' and c.staff_store is not null and c.staff_store <> p_store then
    raise exception 'sin_permiso';
  end if;
end $$;

create or replace function private.open_shift_id(p_store uuid) returns uuid language sql stable as $$
  select id from public.shifts where store_id = p_store and closed_at is null order by opened_at desc limit 1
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
create or replace function public.create_company(
  p_company text, p_store_id uuid, p_store text, p_comuna text, p_owner_name text, p_owner_pin text
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_company uuid; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select company_id into v_company from public.profiles where user_id = auth.uid();
  if v_company is not null then
    return jsonb_build_object('company_id', v_company, 'existing', true);
  end if;
  perform private.check_pin_format(p_owner_pin);
  insert into public.companies(name) values (private.clean_text(p_company, 80)) returning id into v_company;
  insert into public.profiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.stores(id, company_id, name, comuna)
    values (p_store_id, v_company, private.clean_text(p_store, 80), private.clean_text(p_comuna, 60, false));
  insert into public.staff(id, company_id, store_id, name, role)
    values (gen_random_uuid(), v_company, null, private.clean_text(p_owner_name, 60), 'owner') returning id into v_owner;
  insert into private.staff_pins(staff_id, pin_hash) values (v_owner, crypt(p_owner_pin, gen_salt('bf', 10)));
  return jsonb_build_object('company_id', v_company, 'owner_id', v_owner);
end $$;

create or replace function public.staff_login(p_staff_id uuid, p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  s public.staff; pin private.staff_pins; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  select * into s from public.staff where id = p_staff_id and company_id = v_company and active;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'pin_incorrecto'); end if;
  select * into pin from private.staff_pins where staff_id = s.id for update;
  if pin.locked_until is not null and pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', pin.locked_until);
  end if;
  if pin.pin_hash is null or crypt(coalesce(p_pin, ''), pin.pin_hash) <> pin.pin_hash then
    update private.staff_pins
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where staff_id = s.id;
    return jsonb_build_object('ok', false, 'error', case when pin.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - pin.failed));
  end if;
  update private.staff_pins set failed = 0, locked_until = null where staff_id = s.id;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.stores where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.stores where id = v_store and company_id = v_company and active) then
    v_store := null;
  end if;

  delete from private.staff_sessions where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.staff_sessions(token_hash, staff_id, company_id, store_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

create or replace function public.staff_logout(p_token text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  delete from private.staff_sessions
   where token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex')
     and company_id = public.my_company_id();
end $$;

-- ───────── 4. Equipo y bodegas ─────────
create or replace function public.save_staff(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.staff;
begin
  perform private.need_boss(c);
  if p_role not in ('admin', 'cashier', 'owner') then raise exception 'dato_invalido'; end if;
  if p_store_id is not null then
    if not exists (select 1 from public.stores where id = p_store_id and company_id = c.company_id) then raise exception 'bodega_invalida'; end if;
  end if;
  select * into ex from public.staff where id = p_id and company_id = c.company_id;
  if ex.id is null then
    if p_role = 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
    perform private.check_pin_format(p_pin);
    insert into public.staff(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.staff_pins(staff_id, pin_hash) values (p_id, crypt(p_pin, gen_salt('bf', 10)));
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if; -- el rol no se cambia después de crear
    update public.staff set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      perform private.check_pin_format(p_pin);
      insert into private.staff_pins(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
      delete from private.staff_sessions where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

create or replace function public.deactivate_staff(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.staff;
begin
  perform private.need_boss(c);
  select * into ex from public.staff where id = p_id and company_id = c.company_id;
  if ex.id is null then raise exception 'no_existe'; end if;
  if ex.role = 'owner' or ex.id = c.staff_id then raise exception 'sin_permiso'; end if;
  if ex.role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
  update public.staff set active = false where id = ex.id;
  delete from private.staff_sessions where staff_id = ex.id;
end $$;

create or replace function public.add_store(p_token text, p_id uuid, p_name text, p_comuna text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  if c.role <> 'owner' then raise exception 'sin_permiso'; end if;
  insert into public.stores(id, company_id, name, comuna)
    values (p_id, c.company_id, private.clean_text(p_name, 80), private.clean_text(p_comuna, 60, false))
    on conflict (id) do nothing;
end $$;

-- ───────── 5. Productos e inventario ─────────
create or replace function public.save_product(
  p_token text, p_id uuid, p_store_id uuid, p_name text, p_unit text, p_barcode text,
  p_price int, p_cost int, p_min_stock numeric, p_icon text, p_active boolean, p_initial_stock numeric default 0
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.products; v_barcode text := nullif(btrim(coalesce(p_barcode, '')), '');
begin
  perform private.need_boss(c);
  if p_price is null or p_price < 0 or p_price > 10000000 or coalesce(p_cost, 0) < 0 or coalesce(p_cost, 0) > 10000000 then
    raise exception 'dato_invalido';
  end if;
  select * into ex from public.products where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.products(id, company_id, store_id, name, unit, barcode, price, cost, stock, min_stock, icon, active)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_unit, 12, false), v_barcode,
              p_price, coalesce(p_cost, 0), greatest(coalesce(p_initial_stock, 0), 0), greatest(coalesce(p_min_stock, 0), 0),
              private.clean_text(coalesce(p_icon, 'generico'), 20), coalesce(p_active, true));
  else
    perform private.check_store(c, ex.store_id);
    -- el stock no se toca aquí: solo cambia con ventas e ingresos
    update public.products set name = private.clean_text(p_name, 80), unit = private.clean_text(p_unit, 12, false), barcode = v_barcode,
           price = p_price, cost = coalesce(p_cost, 0), min_stock = greatest(coalesce(p_min_stock, 0), 0),
           icon = private.clean_text(coalesce(p_icon, ex.icon), 20), active = coalesce(p_active, ex.active)
     where id = ex.id;
  end if;
end $$;

create or replace function public.restock(p_token text, p_id uuid, p_product_id uuid, p_qty numeric, p_cost int, p_note text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); pr public.products;
begin
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'dato_invalido'; end if;
  select * into pr from public.products where id = p_product_id and company_id = c.company_id for update;
  if pr.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, pr.store_id);
  insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name)
    values (p_id, c.company_id, pr.store_id, pr.id, p_qty, 'ingreso', private.clean_text(p_note, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if; -- ya aplicado (reintento)
  update public.products set stock = stock + p_qty, cost = case when coalesce(p_cost, 0) > 0 then p_cost else cost end where id = pr.id;
end $$;

-- ───────── 6. Clientes y fiado ─────────
create or replace function public.save_customer(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.customers;
begin
  select * into ex from public.customers where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.customers(id, company_id, store_id, name, phone) values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false));
  else
    perform private.check_store(c, ex.store_id);
    update public.customers set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end
     where id = ex.id;
  end if;
end $$;

create or replace function public.mark_notice(p_token text, p_customer_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.customers;
begin
  select * into cu from public.customers where id = p_customer_id and company_id = c.company_id;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  update public.customers set last_notice_at = now() where id = cu.id;
end $$;

create or replace function public.add_fiado(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_detail text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.customers;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 10000000 then raise exception 'dato_invalido'; end if;
  select * into cu from public.customers where id = p_customer_id and company_id = c.company_id and active for update;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  insert into public.fiado_movements(id, company_id, store_id, customer_id, shift_id, type, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'fiado', p_amount, private.clean_text(p_detail, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.customers set debt = debt + p_amount where id = cu.id;
end $$;

create or replace function public.add_abono(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_method text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.customers; v_amount int;
begin
  if p_amount is null or p_amount <= 0 or p_method not in ('efectivo', 'transferencia', 'tarjeta') then raise exception 'dato_invalido'; end if;
  select * into cu from public.customers where id = p_customer_id and company_id = c.company_id for update;
  if cu.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, cu.store_id);
  v_amount := least(p_amount, cu.debt); -- nunca se abona más de lo que se debe
  if v_amount <= 0 then return; end if;
  insert into public.fiado_movements(id, company_id, store_id, customer_id, shift_id, type, method, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'abono', p_method, v_amount, 'Abono en ' || p_method, c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.customers set debt = debt - v_amount where id = cu.id;
end $$;

-- ───────── 7. Ventas ─────────
-- El cliente envía solo qué producto y cuántos. Precio, costo, nombre, total y stock salen de la base.
create or replace function public.create_sale(
  p_token text, p_id uuid, p_store_id uuid, p_items jsonb, p_method text,
  p_cash_received int default null, p_customer_id uuid default null, p_created_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c private.ctx := private.session_ctx(p_token); v_shift uuid; v_total numeric := 0; v_at timestamptz;
  cu public.customers; r record; v_n int;
begin
  if exists (select 1 from public.sales where id = p_id) then
    if not exists (select 1 from public.sales where id = p_id and company_id = c.company_id) then raise exception 'id_en_uso'; end if;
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
  select count(*) into v_n from _lines l join public.products p on p.id = l.product_id and p.company_id = c.company_id and p.store_id = p_store_id;
  if v_n <> (select count(*) from _lines) then raise exception 'producto_invalido'; end if;
  select coalesce(sum(round(p.price * l.qty)), 0) into v_total from _lines l join public.products p on p.id = l.product_id;
  if p_method = 'efectivo' and p_cash_received is not null and p_cash_received < v_total then raise exception 'efectivo_insuficiente'; end if;

  if p_method = 'fiado' then
    select * into cu from public.customers where id = p_customer_id and company_id = c.company_id and store_id = p_store_id and active for update;
    if cu.id is null then raise exception 'cliente_invalido'; end if;
  end if;

  insert into public.sales(id, company_id, store_id, shift_id, staff_id, staff_name, customer_id, method, total, cash_received, created_at)
    values (p_id, c.company_id, p_store_id, v_shift, c.staff_id, c.name, case when p_method = 'fiado' then cu.id end,
            p_method, v_total, case when p_method = 'efectivo' then p_cash_received end, v_at);
  insert into public.sale_items(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, p.id, p.name, l.qty, p.price, p.cost
      from _lines l join public.products p on p.id = l.product_id;
  -- Stock: una venta en el mostrador ya ocurrió, así que puede dejar el stock en negativo (señal de que falta ingresar mercadería).
  for r in select product_id, qty from _lines loop
    update public.products set stock = stock - r.qty where id = r.product_id;
  end loop;
  if p_method = 'fiado' then
    insert into public.fiado_movements(id, company_id, store_id, customer_id, sale_id, shift_id, type, amount, detail, staff_name, created_at)
      values (gen_random_uuid(), c.company_id, p_store_id, cu.id, p_id, v_shift, 'fiado', v_total,
              (select left(string_agg(name, ', '), 200) from public.sale_items where sale_id = p_id), c.name, v_at);
    update public.customers set debt = debt + v_total where id = cu.id;
  end if;
  drop table _lines;
  return jsonb_build_object('id', p_id, 'total', v_total);
end $$;

create or replace function public.void_sale(p_token text, p_sale_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); s public.sales;
begin
  select * into s from public.sales where id = p_sale_id and company_id = c.company_id for update;
  if s.id is null then raise exception 'no_existe'; end if;
  if s.voided then return; end if;
  perform private.check_store(c, s.store_id);
  -- Solo el dueño/admin anula cualquier venta; un cajero solo las suyas y con la caja aún abierta.
  if not private.is_boss(c) then
    if s.staff_id is distinct from c.staff_id or s.shift_id is null
       or not exists (select 1 from public.shifts where id = s.shift_id and closed_at is null) then
      raise exception 'sin_permiso';
    end if;
  end if;
  update public.products p set stock = p.stock + i.qty from public.sale_items i where i.sale_id = s.id and i.product_id = p.id;
  if s.method = 'fiado' and s.customer_id is not null then
    update public.customers set debt = debt - s.total where id = s.customer_id;
    delete from public.fiado_movements where sale_id = s.id;
  end if;
  update public.sales set voided = true where id = s.id;
end $$;

-- ───────── 8. Caja ─────────
create or replace function public.open_shift(p_token text, p_id uuid, p_store_id uuid, p_opening_cash int) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  if exists (select 1 from public.shifts where id = p_id) then return; end if;
  perform private.check_store(c, p_store_id);
  if p_opening_cash is null or p_opening_cash < 0 or p_opening_cash > 100000000 then raise exception 'dato_invalido'; end if;
  perform pg_advisory_xact_lock(hashtext(p_store_id::text));
  if private.open_shift_id(p_store_id) is not null then raise exception 'caja_ya_abierta'; end if;
  insert into public.shifts(id, company_id, store_id, staff_id, staff_name, opening_cash) values (p_id, c.company_id, p_store_id, c.staff_id, c.name, p_opening_cash);
end $$;

create or replace function public.add_cash_movement(p_token text, p_id uuid, p_shift_id uuid, p_type text, p_amount int, p_note text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); sh public.shifts;
begin
  if p_type not in ('retiro', 'gasto', 'ingreso') or p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'dato_invalido'; end if;
  select * into sh from public.shifts where id = p_shift_id and company_id = c.company_id;
  if sh.id is null then raise exception 'no_existe'; end if;
  if sh.closed_at is not null then raise exception 'caja_cerrada'; end if;
  perform private.check_store(c, sh.store_id);
  insert into public.cash_movements(id, company_id, store_id, shift_id, type, amount, note, staff_name)
    values (p_id, c.company_id, sh.store_id, sh.id, p_type, p_amount, private.clean_text(p_note, 200, false), c.name) on conflict (id) do nothing;
end $$;

-- El efectivo esperado lo calcula el servidor: apertura + ventas en efectivo + abonos en efectivo + ingresos − retiros − gastos.
create or replace function public.close_shift(p_token text, p_shift_id uuid, p_counted int, p_note text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); sh public.shifts; v_expected int;
begin
  if p_counted is null or p_counted < 0 then raise exception 'dato_invalido'; end if;
  select * into sh from public.shifts where id = p_shift_id and company_id = c.company_id for update;
  if sh.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, sh.store_id);
  if sh.closed_at is not null then return jsonb_build_object('expected', sh.expected_cash, 'duplicate', true); end if;
  select sh.opening_cash
         + coalesce((select sum(total) from public.sales where shift_id = sh.id and not voided and method = 'efectivo'), 0)
         + coalesce((select sum(amount) from public.fiado_movements where shift_id = sh.id and type = 'abono' and method = 'efectivo'), 0)
         + coalesce((select sum(case type when 'ingreso' then amount else -amount end) from public.cash_movements where shift_id = sh.id), 0)
    into v_expected;
  update public.shifts set closed_at = now(), expected_cash = v_expected, counted_cash = p_counted, note = private.clean_text(p_note, 300, false) where id = sh.id;
  return jsonb_build_object('expected', v_expected, 'difference', p_counted - v_expected);
end $$;

-- ───────── 9. Permisos de ejecución ─────────
do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('create_company','staff_login','staff_logout','save_staff','deactivate_staff','add_store',
              'save_product','restock','save_customer','mark_notice','add_fiado','add_abono','create_sale','void_sale','open_shift','add_cash_movement','close_shift')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- ═════════ 0003_pos_comercial.sql ═════════
-- SYNTECH Bodega · punto de venta avanzado y crédito de clientes
-- SKU, cupo de crédito por cliente, descuento, monto libre y pago mixto (varios medios en una venta).
-- Igual que en 0002: el servidor calcula precios y totales; el cliente solo dice qué producto, cuántos y cómo paga.

alter table public.products add column if not exists sku text;
create unique index if not exists products_sku_uq on public.products (store_id, sku) where sku is not null and sku <> '';

alter table public.customers add column if not exists credit_limit int check (credit_limit is null or credit_limit >= 0); -- null = sin tope

alter table public.sales add column if not exists subtotal int;
alter table public.sales add column if not exists discount int not null default 0 check (discount >= 0);
alter table public.sales drop constraint if exists sales_method_check;
alter table public.sales add constraint sales_method_check check (method in ('efectivo','tarjeta','transferencia','fiado','mixto'));

create table if not exists public.sale_payments (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  sale_id uuid not null references public.sales(id) on delete cascade,
  method text not null check (method in ('efectivo','tarjeta','transferencia','fiado')),
  amount int not null check (amount > 0)
);
create index if not exists sale_payments_sale on public.sale_payments (sale_id);
alter table public.sale_payments enable row level security;
drop policy if exists sale_payments_select on public.sale_payments;
create policy sale_payments_select on public.sale_payments for select to authenticated using (company_id = public.my_company_id());
revoke all on public.sale_payments from anon, authenticated;
grant select on public.sale_payments to authenticated;

-- Ventas ya existentes: un único pago por el total.
insert into public.sale_payments(company_id, sale_id, method, amount)
  select s.company_id, s.id, s.method, s.total from public.sales s
   where s.total > 0 and s.method <> 'mixto' and not exists (select 1 from public.sale_payments p where p.sale_id = s.id);

-- ───────── Productos con SKU ─────────
drop function if exists public.save_product(text, uuid, uuid, text, text, text, int, int, numeric, text, boolean, numeric);
create or replace function public.save_product(
  p_token text, p_id uuid, p_store_id uuid, p_name text, p_unit text, p_barcode text,
  p_price int, p_cost int, p_min_stock numeric, p_icon text, p_active boolean, p_initial_stock numeric default 0, p_sku text default null
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.products;
  v_barcode text := nullif(btrim(coalesce(p_barcode, '')), ''); v_sku text := nullif(btrim(coalesce(p_sku, '')), '');
begin
  perform private.need_boss(c);
  if p_price is null or p_price < 0 or p_price > 10000000 or coalesce(p_cost, 0) < 0 or coalesce(p_cost, 0) > 10000000 then
    raise exception 'dato_invalido';
  end if;
  select * into ex from public.products where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.products(id, company_id, store_id, name, unit, barcode, sku, price, cost, stock, min_stock, icon, active)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_unit, 12, false), v_barcode, left(v_sku, 30),
              p_price, coalesce(p_cost, 0), greatest(coalesce(p_initial_stock, 0), 0), greatest(coalesce(p_min_stock, 0), 0),
              private.clean_text(coalesce(p_icon, 'generico'), 20), coalesce(p_active, true));
  else
    perform private.check_store(c, ex.store_id);
    update public.products set name = private.clean_text(p_name, 80), unit = private.clean_text(p_unit, 12, false), barcode = v_barcode, sku = left(v_sku, 30),
           price = p_price, cost = coalesce(p_cost, 0), min_stock = greatest(coalesce(p_min_stock, 0), 0),
           icon = private.clean_text(coalesce(p_icon, ex.icon), 20), active = coalesce(p_active, ex.active)
     where id = ex.id;
  end if;
end $$;

-- ───────── Clientes con cupo de crédito ─────────
drop function if exists public.save_customer(text, uuid, uuid, text, text, boolean);
create or replace function public.save_customer(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true, p_credit_limit int default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.customers;
begin
  if p_credit_limit is not null and (p_credit_limit < 0 or p_credit_limit > 100000000) then raise exception 'dato_invalido'; end if;
  select * into ex from public.customers where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.customers(id, company_id, store_id, name, phone, credit_limit)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false), case when private.is_boss(c) then p_credit_limit end);
  else
    perform private.check_store(c, ex.store_id);
    update public.customers set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end,
           credit_limit = case when private.is_boss(c) then p_credit_limit else credit_limit end -- solo el jefe cambia el cupo
     where id = ex.id;
  end if;
end $$;

create or replace function public.add_fiado(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_detail text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.customers;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'dato_invalido'; end if;
  select * into cu from public.customers where id = p_customer_id and company_id = c.company_id and active for update;
  if cu.id is null then raise exception 'cliente_invalido'; end if;
  perform private.check_store(c, cu.store_id);
  if cu.credit_limit is not null and cu.debt + p_amount > cu.credit_limit then raise exception 'cupo_excedido'; end if;
  insert into public.fiado_movements(id, company_id, store_id, customer_id, shift_id, type, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'fiado', p_amount, private.clean_text(p_detail, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.customers set debt = debt + p_amount where id = cu.id;
end $$;

-- ───────── Venta: monto libre, descuento y pago mixto ─────────
-- p_items: [{product_id, qty}] o monto libre {free:true, name, price, qty}
-- p_payments: [{method, amount}] cuya suma debe ser igual al total. p_cash_received: efectivo entregado por el cliente (para el vuelto).
-- Descuento: el jefe puede dar cualquiera; el vendedor hasta 10% del subtotal.
drop function if exists public.create_sale(text, uuid, uuid, jsonb, text, int, uuid, timestamptz);
create or replace function public.create_sale(
  p_token text, p_id uuid, p_store_id uuid, p_items jsonb, p_payments jsonb, p_discount int default 0,
  p_cash_received int default null, p_customer_id uuid default null, p_created_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c private.ctx := private.session_ctx(p_token); v_shift uuid; v_sub numeric := 0; v_total numeric; v_at timestamptz;
  cu public.customers; r record; v_n int; v_paid numeric; v_cash numeric := 0; v_fiado numeric := 0; v_npay int; v_method text;
begin
  if exists (select 1 from public.sales where id = p_id) then
    if not exists (select 1 from public.sales where id = p_id and company_id = c.company_id) then raise exception 'id_en_uso'; end if;
    return jsonb_build_object('id', p_id, 'duplicate', true);
  end if;
  perform private.check_store(c, p_store_id);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'carrito_invalido'; end if;
  if jsonb_typeof(p_payments) <> 'array' or jsonb_array_length(p_payments) not between 1 and 4 then raise exception 'pago_invalido'; end if;
  v_shift := private.open_shift_id(p_store_id);
  if v_shift is null then raise exception 'caja_cerrada'; end if;
  v_at := least(now(), greatest(coalesce(p_created_at, now()), now() - interval '3 days'));

  create temp table _lines on commit drop as
    select (i->>'product_id')::uuid as product_id, sum((i->>'qty')::numeric) as qty
      from jsonb_array_elements(p_items) i where coalesce((i->>'free')::boolean, false) = false group by 1;
  create temp table _free on commit drop as
    select private.clean_text(i->>'name', 80) as name, (i->>'price')::int as price, (i->>'qty')::numeric as qty
      from jsonb_array_elements(p_items) i where coalesce((i->>'free')::boolean, false);
  if exists (select 1 from _lines where product_id is null or qty is null or qty <= 0 or qty > 10000)
     or exists (select 1 from _free where price is null or price <= 0 or price > 10000000 or qty is null or qty <= 0 or qty > 10000) then
    raise exception 'carrito_invalido';
  end if;
  select count(*) into v_n from _lines l join public.products p on p.id = l.product_id and p.company_id = c.company_id and p.store_id = p_store_id;
  if v_n <> (select count(*) from _lines) then raise exception 'producto_invalido'; end if;
  select coalesce(sum(round(p.price * l.qty)), 0) into v_sub from _lines l join public.products p on p.id = l.product_id;
  v_sub := v_sub + coalesce((select sum(round(price * qty)) from _free), 0);

  p_discount := coalesce(p_discount, 0);
  if p_discount < 0 or p_discount >= v_sub then raise exception 'descuento_invalido'; end if;
  if not private.is_boss(c) and p_discount > floor(v_sub * 0.10) then raise exception 'descuento_no_permitido'; end if;
  v_total := v_sub - p_discount;

  create temp table _pays on commit drop as
    select i->>'method' as method, (i->>'amount')::int as amount from jsonb_array_elements(p_payments) i;
  if exists (select 1 from _pays where method not in ('efectivo','tarjeta','transferencia','fiado') or amount is null or amount <= 0) then raise exception 'pago_invalido'; end if;
  if (select count(distinct method) from _pays) <> (select count(*) from _pays) then raise exception 'pago_invalido'; end if;
  select coalesce(sum(amount), 0) into v_paid from _pays;
  if v_paid <> v_total then raise exception 'pago_no_cuadra'; end if;
  select coalesce(sum(amount), 0) into v_cash from _pays where method = 'efectivo';
  select coalesce(sum(amount), 0) into v_fiado from _pays where method = 'fiado';
  if p_cash_received is not null and v_cash > 0 and p_cash_received < v_cash then raise exception 'efectivo_insuficiente'; end if;

  if v_fiado > 0 then
    select * into cu from public.customers where id = p_customer_id and company_id = c.company_id and store_id = p_store_id and active for update;
    if cu.id is null then raise exception 'cliente_invalido'; end if;
    if cu.credit_limit is not null and cu.debt + v_fiado > cu.credit_limit then raise exception 'cupo_excedido'; end if;
  end if;

  select count(*) into v_npay from _pays;
  v_method := case when v_npay = 1 then (select method from _pays) else 'mixto' end;
  insert into public.sales(id, company_id, store_id, shift_id, staff_id, staff_name, customer_id, method, subtotal, discount, total, cash_received, created_at)
    values (p_id, c.company_id, p_store_id, v_shift, c.staff_id, c.name, case when v_fiado > 0 then cu.id end, v_method, v_sub, p_discount, v_total,
            case when v_cash > 0 then p_cash_received end, v_at);
  insert into public.sale_payments(company_id, sale_id, method, amount) select c.company_id, p_id, method, amount from _pays;
  insert into public.sale_items(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, p.id, p.name, l.qty, p.price, p.cost from _lines l join public.products p on p.id = l.product_id;
  insert into public.sale_items(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, null, name, qty, price, 0 from _free;
  for r in select product_id, qty from _lines loop
    update public.products set stock = stock - r.qty where id = r.product_id;
  end loop;
  if v_fiado > 0 then
    insert into public.fiado_movements(id, company_id, store_id, customer_id, sale_id, shift_id, type, amount, detail, staff_name, created_at)
      values (gen_random_uuid(), c.company_id, p_store_id, cu.id, p_id, v_shift, 'fiado', v_fiado,
              (select left(string_agg(name, ', '), 200) from public.sale_items where sale_id = p_id), c.name, v_at);
    update public.customers set debt = debt + v_fiado where id = cu.id;
  end if;
  drop table _lines; drop table _free; drop table _pays;
  return jsonb_build_object('id', p_id, 'total', v_total);
end $$;

create or replace function public.void_sale(p_token text, p_sale_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); s public.sales; v_fiado numeric;
begin
  select * into s from public.sales where id = p_sale_id and company_id = c.company_id for update;
  if s.id is null then raise exception 'no_existe'; end if;
  if s.voided then return; end if;
  perform private.check_store(c, s.store_id);
  if not private.is_boss(c) then
    if s.staff_id is distinct from c.staff_id or s.shift_id is null
       or not exists (select 1 from public.shifts where id = s.shift_id and closed_at is null) then
      raise exception 'sin_permiso';
    end if;
  end if;
  update public.products p set stock = p.stock + i.qty from public.sale_items i where i.sale_id = s.id and i.product_id = p.id;
  select coalesce(sum(amount), 0) into v_fiado from public.fiado_movements where sale_id = s.id and type = 'fiado';
  if v_fiado > 0 and s.customer_id is not null then
    update public.customers set debt = debt - v_fiado where id = s.customer_id;
    delete from public.fiado_movements where sale_id = s.id;
  end if;
  update public.sales set voided = true where id = s.id;
end $$;

-- Efectivo esperado: apertura + pagos en efectivo + abonos en efectivo + ingresos − retiros − gastos.
create or replace function public.close_shift(p_token text, p_shift_id uuid, p_counted int, p_note text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); sh public.shifts; v_expected int;
begin
  if p_counted is null or p_counted < 0 then raise exception 'dato_invalido'; end if;
  select * into sh from public.shifts where id = p_shift_id and company_id = c.company_id for update;
  if sh.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, sh.store_id);
  if sh.closed_at is not null then return jsonb_build_object('expected', sh.expected_cash, 'duplicate', true); end if;
  select sh.opening_cash
         + coalesce((select sum(p.amount) from public.sale_payments p join public.sales s on s.id = p.sale_id
                      where s.shift_id = sh.id and not s.voided and p.method = 'efectivo'), 0)
         + coalesce((select sum(amount) from public.fiado_movements where shift_id = sh.id and type = 'abono' and method = 'efectivo'), 0)
         + coalesce((select sum(case type when 'ingreso' then amount else -amount end) from public.cash_movements where shift_id = sh.id), 0)
    into v_expected;
  update public.shifts set closed_at = now(), expected_cash = v_expected, counted_cash = p_counted, note = private.clean_text(p_note, 300, false) where id = sh.id;
  return jsonb_build_object('expected', v_expected, 'difference', p_counted - v_expected);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('save_product','save_customer','add_fiado','create_sale','void_sale','close_shift')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- ═════════ 0004_inventario.sql ═════════
-- SYNTECH Bodega · inventario: movimientos inmutables (mermas, ajustes), traspasos entre bodegas con guía,
-- lotes con vencimiento, proveedores, órdenes de compra con recepción parcial y cuentas por pagar.
-- Igual que 0002/0003: el cliente no escribe tablas, solo llama a estas funciones; el servidor valida rol, bodega y cantidades.
-- Kardex: stock_movements es solo-inserción (ni siquiera las funciones lo modifican). Las ventas quedan registradas en sale_items.

alter table public.stock_movements add column if not exists ref text;

-- ───────── Tablas nuevas ─────────
create table public.suppliers (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  name text not null,
  rut text not null default '',
  phone text not null default '',
  email text not null default '',
  payment_days int not null default 0 check (payment_days between 0 and 365),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.product_lots (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  lot_code text not null default '',
  expires_on date,
  qty_initial numeric(12,3) not null check (qty_initial > 0),
  qty_remaining numeric(12,3) not null check (qty_remaining >= 0),
  received_at timestamptz not null default now()
);
create index on public.product_lots (product_id);
create index on public.product_lots (store_id, expires_on) where qty_remaining > 0;

create table public.transfers (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  folio int not null,
  from_store uuid not null references public.stores(id) on delete cascade,
  to_store uuid not null references public.stores(id) on delete cascade,
  status text not null default 'enviado' check (status in ('enviado','recibido','anulado')),
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  received_by text,
  received_at timestamptz,
  unique (company_id, folio),
  check (from_store <> to_store)
);
create table public.transfer_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  transfer_id uuid not null references public.transfers(id) on delete cascade,
  product_id uuid references public.products(id) on delete set null,
  name text not null, sku text, barcode text, unit text not null default 'unid.',
  price int not null default 0, cost int not null default 0,
  qty numeric(12,3) not null check (qty > 0)
);
create index on public.transfer_items (transfer_id);

create table public.purchase_orders (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  folio int not null,
  status text not null default 'borrador' check (status in ('borrador','enviada','parcial','recibida','anulada')),
  expected_on date,
  note text not null default '',
  created_by text not null default '',
  created_at timestamptz not null default now(),
  unique (company_id, folio)
);
create table public.purchase_items (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id) on delete cascade,
  purchase_id uuid not null references public.purchase_orders(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete restrict,
  qty_ordered numeric(12,3) not null check (qty_ordered > 0),
  qty_received numeric(12,3) not null default 0 check (qty_received >= 0),
  unit_cost int not null check (unit_cost >= 0)
);
create index on public.purchase_items (purchase_id);

create table public.payables (
  id uuid primary key,
  company_id uuid not null references public.companies(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  supplier_id uuid not null references public.suppliers(id) on delete restrict,
  purchase_id uuid references public.purchase_orders(id) on delete set null,
  amount int not null check (amount >= 0),
  due_on date not null,
  paid_at timestamptz,
  paid_method text,
  created_at timestamptz not null default now()
);
create index on public.payables (supplier_id);

do $$
declare t text;
begin
  foreach t in array array['suppliers','product_lots','transfers','transfer_items','purchase_orders','purchase_items','payables']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for select to authenticated using (company_id = public.my_company_id())', t || '_select', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to authenticated', t);
  end loop;
end $$;

-- ───────── Lotes: FEFO (primero vence, primero sale) ─────────
create or replace function private.consume_lots(p_product uuid, p_qty numeric) returns void
language plpgsql security definer set search_path = public, pg_temp as $$
declare l record; v_left numeric := p_qty; v_take numeric;
begin
  for l in select id, qty_remaining from public.product_lots
            where product_id = p_product and qty_remaining > 0
            order by expires_on nulls last, received_at for update
  loop
    exit when v_left <= 0;
    v_take := least(l.qty_remaining, v_left);
    update public.product_lots set qty_remaining = qty_remaining - v_take where id = l.id;
    v_left := v_left - v_take;
  end loop;
end $$;

create or replace function private.tg_sale_item_lots() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
begin
  if new.product_id is not null then perform private.consume_lots(new.product_id, new.qty); end if;
  return new;
end $$;
create trigger sale_items_lots after insert on public.sale_items for each row execute function private.tg_sale_item_lots();

-- Al anular una venta, lo vendido vuelve al lote más reciente que ya tenía consumo.
create or replace function private.tg_sale_void_lots() returns trigger
language plpgsql security definer set search_path = public, pg_temp as $$
declare i record; v_lot uuid;
begin
  if new.voided and not old.voided then
    for i in select product_id, qty from public.sale_items where sale_id = new.id and product_id is not null loop
      select id into v_lot from public.product_lots where product_id = i.product_id and qty_remaining < qty_initial order by received_at desc limit 1;
      if v_lot is not null then
        update public.product_lots set qty_remaining = least(qty_initial, qty_remaining + i.qty) where id = v_lot;
      end if;
    end loop;
  end if;
  return new;
end $$;
create trigger sales_void_lots after update of voided on public.sales for each row execute function private.tg_sale_void_lots();

-- ───────── Ingreso con lote y vencimiento ─────────
drop function if exists public.restock(text, uuid, uuid, numeric, int, text);
create or replace function public.restock(p_token text, p_id uuid, p_product_id uuid, p_qty numeric, p_cost int, p_note text, p_lot text default null, p_expires date default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); pr public.products;
begin
  if p_qty is null or p_qty <= 0 or p_qty > 100000 then raise exception 'dato_invalido'; end if;
  select * into pr from public.products where id = p_product_id and company_id = c.company_id for update;
  if pr.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, pr.store_id);
  insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name)
    values (p_id, c.company_id, pr.store_id, pr.id, p_qty, 'ingreso', private.clean_text(p_note, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.products set stock = stock + p_qty, cost = case when coalesce(p_cost, 0) > 0 then p_cost else cost end where id = pr.id;
  if p_expires is not null or nullif(btrim(coalesce(p_lot, '')), '') is not null then
    insert into public.product_lots(company_id, store_id, product_id, lot_code, expires_on, qty_initial, qty_remaining)
      values (c.company_id, pr.store_id, pr.id, private.clean_text(p_lot, 40, false), p_expires, p_qty, p_qty);
  end if;
end $$;

-- ───────── Mermas y ajustes (motivo obligatorio) ─────────
create or replace function public.adjust_stock(p_token text, p_id uuid, p_product_id uuid, p_delta numeric, p_reason text, p_note text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); pr public.products;
begin
  if p_reason not in ('merma', 'ajuste') or p_delta is null or p_delta = 0 or abs(p_delta) > 100000 then raise exception 'dato_invalido'; end if;
  if p_reason = 'merma' and p_delta > 0 then raise exception 'dato_invalido'; end if;
  if p_reason = 'ajuste' then perform private.need_boss(c); end if;
  select * into pr from public.products where id = p_product_id and company_id = c.company_id for update;
  if pr.id is null then raise exception 'no_existe'; end if;
  perform private.check_store(c, pr.store_id);
  insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name)
    values (p_id, c.company_id, pr.store_id, pr.id, p_delta, p_reason, private.clean_text(p_note, 200), c.name) -- motivo obligatorio
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.products set stock = stock + p_delta where id = pr.id;
  if p_delta < 0 then perform private.consume_lots(pr.id, -p_delta); end if;
end $$;

-- ───────── Traspasos entre bodegas ─────────
create or replace function public.create_transfer(p_token text, p_id uuid, p_from uuid, p_to uuid, p_items jsonb, p_note text) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); v_folio int; i record; pr public.products;
begin
  perform private.need_boss(c);
  if exists (select 1 from public.transfers where id = p_id) then
    if not exists (select 1 from public.transfers where id = p_id and company_id = c.company_id) then raise exception 'id_en_uso'; end if;
    return jsonb_build_object('id', p_id, 'duplicate', true);
  end if;
  if p_from is null or p_to is null or p_from = p_to then raise exception 'dato_invalido'; end if;
  perform private.check_store(c, p_from); perform private.check_store(c, p_to);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'carrito_invalido'; end if;
  perform pg_advisory_xact_lock(hashtext('transfer' || c.company_id::text));
  select coalesce(max(folio), 0) + 1 into v_folio from public.transfers where company_id = c.company_id;
  insert into public.transfers(id, company_id, folio, from_store, to_store, note, created_by)
    values (p_id, c.company_id, v_folio, p_from, p_to, private.clean_text(p_note, 200, false), c.name);
  for i in select (x->>'product_id')::uuid as product_id, sum((x->>'qty')::numeric) as qty from jsonb_array_elements(p_items) x group by 1 loop
    if i.qty is null or i.qty <= 0 or i.qty > 100000 then raise exception 'carrito_invalido'; end if;
    select * into pr from public.products where id = i.product_id and company_id = c.company_id and store_id = p_from for update;
    if pr.id is null then raise exception 'producto_invalido'; end if;
    if pr.stock < i.qty then raise exception 'stock_insuficiente'; end if;
    insert into public.transfer_items(company_id, transfer_id, product_id, name, sku, barcode, unit, price, cost, qty)
      values (c.company_id, p_id, pr.id, pr.name, pr.sku, pr.barcode, pr.unit, pr.price, pr.cost, i.qty);
    update public.products set stock = stock - i.qty where id = pr.id;
    perform private.consume_lots(pr.id, i.qty);
    insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name, ref)
      values (gen_random_uuid(), c.company_id, p_from, pr.id, -i.qty, 'traspaso_salida', 'Guía TR-' || v_folio, c.name, 'TR-' || v_folio);
  end loop;
  return jsonb_build_object('id', p_id, 'folio', v_folio);
end $$;

create or replace function public.receive_transfer(p_token text, p_transfer_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); t public.transfers; i record; v_prod uuid;
begin
  select * into t from public.transfers where id = p_transfer_id and company_id = c.company_id for update;
  if t.id is null then raise exception 'no_existe'; end if;
  if t.status = 'recibido' then return; end if;
  if t.status <> 'enviado' then raise exception 'estado_invalido'; end if;
  perform private.check_store(c, t.to_store);
  for i in select * from public.transfer_items where transfer_id = t.id loop
    select id into v_prod from public.products
     where store_id = t.to_store and company_id = c.company_id
       and ((i.sku is not null and i.sku <> '' and sku = i.sku) or (i.barcode is not null and i.barcode <> '' and barcode = i.barcode) or lower(name) = lower(i.name))
     order by (sku = i.sku) desc nulls last limit 1;
    if v_prod is null then -- el producto no existe en la bodega destino: se crea con los datos del origen
      v_prod := gen_random_uuid();
      insert into public.products(id, company_id, store_id, name, unit, barcode, sku, price, cost, stock, min_stock, icon)
        values (v_prod, c.company_id, t.to_store, i.name, i.unit, nullif(i.barcode, ''), nullif(i.sku, ''), i.price, i.cost, 0, 0, 'generico');
    end if;
    update public.products set stock = stock + i.qty where id = v_prod;
    insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name, ref)
      values (gen_random_uuid(), c.company_id, t.to_store, v_prod, i.qty, 'traspaso_entrada', 'Guía TR-' || t.folio, c.name, 'TR-' || t.folio);
  end loop;
  update public.transfers set status = 'recibido', received_by = c.name, received_at = now() where id = t.id;
end $$;

create or replace function public.cancel_transfer(p_token text, p_transfer_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); t public.transfers; i record;
begin
  perform private.need_boss(c);
  select * into t from public.transfers where id = p_transfer_id and company_id = c.company_id for update;
  if t.id is null then raise exception 'no_existe'; end if;
  if t.status = 'anulado' then return; end if;
  if t.status <> 'enviado' then raise exception 'estado_invalido'; end if;
  for i in select * from public.transfer_items where transfer_id = t.id and product_id is not null loop
    update public.products set stock = stock + i.qty where id = i.product_id;
    insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name, ref)
      values (gen_random_uuid(), c.company_id, t.from_store, i.product_id, i.qty, 'traspaso_anulado', 'Anulación guía TR-' || t.folio, c.name, 'TR-' || t.folio);
  end loop;
  update public.transfers set status = 'anulado' where id = t.id;
end $$;

-- ───────── Proveedores ─────────
create or replace function public.save_supplier(p_token text, p_id uuid, p_name text, p_rut text, p_phone text, p_email text, p_payment_days int, p_active boolean default true) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  if p_payment_days is null or p_payment_days not between 0 and 365 then raise exception 'dato_invalido'; end if;
  insert into public.suppliers(id, company_id, name, rut, phone, email, payment_days, active)
    values (p_id, c.company_id, private.clean_text(p_name, 80), private.clean_text(p_rut, 20, false), private.clean_text(p_phone, 30, false), private.clean_text(p_email, 80, false), p_payment_days, coalesce(p_active, true))
  on conflict (id) do update set name = excluded.name, rut = excluded.rut, phone = excluded.phone, email = excluded.email,
    payment_days = excluded.payment_days, active = excluded.active
    where public.suppliers.company_id = c.company_id;
end $$;

-- ───────── Órdenes de compra ─────────
create or replace function public.save_purchase(p_token text, p_id uuid, p_store_id uuid, p_supplier_id uuid, p_items jsonb, p_expected_on date, p_note text, p_send boolean default false) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); po public.purchase_orders; v_folio int; i record;
begin
  perform private.need_boss(c);
  perform private.check_store(c, p_store_id);
  if not exists (select 1 from public.suppliers where id = p_supplier_id and company_id = c.company_id and active) then raise exception 'proveedor_invalido'; end if;
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'carrito_invalido'; end if;
  select * into po from public.purchase_orders where id = p_id and company_id = c.company_id for update;
  if po.id is not null and po.status <> 'borrador' then return jsonb_build_object('id', p_id, 'folio', po.folio, 'duplicate', true); end if;
  if po.id is null then
    perform pg_advisory_xact_lock(hashtext('po' || c.company_id::text));
    select coalesce(max(folio), 0) + 1 into v_folio from public.purchase_orders where company_id = c.company_id;
    insert into public.purchase_orders(id, company_id, store_id, supplier_id, folio, status, expected_on, note, created_by)
      values (p_id, c.company_id, p_store_id, p_supplier_id, v_folio, case when p_send then 'enviada' else 'borrador' end, p_expected_on, private.clean_text(p_note, 200, false), c.name);
  else
    v_folio := po.folio;
    update public.purchase_orders set supplier_id = p_supplier_id, store_id = p_store_id, expected_on = p_expected_on, note = private.clean_text(p_note, 200, false),
           status = case when p_send then 'enviada' else 'borrador' end where id = po.id;
    delete from public.purchase_items where purchase_id = po.id;
  end if;
  for i in select (x->>'product_id')::uuid as product_id, sum((x->>'qty')::numeric) as qty, max((x->>'unit_cost')::int) as unit_cost from jsonb_array_elements(p_items) x group by 1 loop
    if i.qty is null or i.qty <= 0 or i.qty > 100000 or i.unit_cost is null or i.unit_cost < 0 or i.unit_cost > 10000000 then raise exception 'carrito_invalido'; end if;
    if not exists (select 1 from public.products where id = i.product_id and company_id = c.company_id and store_id = p_store_id) then raise exception 'producto_invalido'; end if;
    insert into public.purchase_items(company_id, purchase_id, product_id, qty_ordered, unit_cost) values (c.company_id, p_id, i.product_id, i.qty, i.unit_cost);
  end loop;
  return jsonb_build_object('id', p_id, 'folio', v_folio);
end $$;

create or replace function public.send_purchase(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  update public.purchase_orders set status = 'enviada' where id = p_id and company_id = c.company_id and status = 'borrador';
end $$;

create or replace function public.cancel_purchase(p_token text, p_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  if exists (select 1 from public.purchase_items where purchase_id = p_id and company_id = c.company_id and qty_received > 0) then raise exception 'estado_invalido'; end if;
  update public.purchase_orders set status = 'anulada' where id = p_id and company_id = c.company_id and status in ('borrador', 'enviada');
end $$;

-- Recepción parcial o total: suma al stock, deja el costo de compra, crea lotes y genera la cuenta por pagar de lo recibido.
create or replace function public.receive_purchase(p_token text, p_receipt_id uuid, p_purchase_id uuid, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); po public.purchase_orders; it public.purchase_items; x record; v_total numeric := 0; v_days int; v_left int;
begin
  perform private.need_boss(c);
  if exists (select 1 from public.payables where id = p_receipt_id) then return jsonb_build_object('duplicate', true); end if;
  select * into po from public.purchase_orders where id = p_purchase_id and company_id = c.company_id for update;
  if po.id is null then raise exception 'no_existe'; end if;
  if po.status not in ('enviada', 'parcial') then raise exception 'estado_invalido'; end if;
  perform private.check_store(c, po.store_id);
  if jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) not between 1 and 200 then raise exception 'carrito_invalido'; end if;
  for x in select (e->>'item_id')::uuid as item_id, (e->>'qty')::numeric as qty, e->>'lot' as lot, nullif(e->>'expires_on', '')::date as expires_on from jsonb_array_elements(p_items) e loop
    if x.qty is null or x.qty <= 0 then continue; end if;
    select * into it from public.purchase_items where id = x.item_id and purchase_id = po.id for update;
    if it.id is null then raise exception 'carrito_invalido'; end if;
    if it.qty_received + x.qty > it.qty_ordered then raise exception 'recepcion_excede'; end if;
    update public.purchase_items set qty_received = qty_received + x.qty where id = it.id;
    update public.products set stock = stock + x.qty, cost = it.unit_cost where id = it.product_id;
    insert into public.stock_movements(id, company_id, store_id, product_id, delta, reason, note, staff_name, ref)
      values (gen_random_uuid(), c.company_id, po.store_id, it.product_id, x.qty, 'compra', 'Orden OC-' || po.folio, c.name, 'OC-' || po.folio);
    if x.expires_on is not null or nullif(btrim(coalesce(x.lot, '')), '') is not null then
      insert into public.product_lots(company_id, store_id, product_id, lot_code, expires_on, qty_initial, qty_remaining)
        values (c.company_id, po.store_id, it.product_id, private.clean_text(x.lot, 40, false), x.expires_on, x.qty, x.qty);
    end if;
    v_total := v_total + round(x.qty * it.unit_cost);
  end loop;
  if v_total = 0 then raise exception 'dato_invalido'; end if;
  select payment_days into v_days from public.suppliers where id = po.supplier_id;
  insert into public.payables(id, company_id, store_id, supplier_id, purchase_id, amount, due_on)
    values (p_receipt_id, c.company_id, po.store_id, po.supplier_id, po.id, v_total, current_date + coalesce(v_days, 0));
  select count(*) into v_left from public.purchase_items where purchase_id = po.id and qty_received < qty_ordered;
  update public.purchase_orders set status = case when v_left = 0 then 'recibida' else 'parcial' end where id = po.id;
  return jsonb_build_object('payable', v_total, 'status', case when v_left = 0 then 'recibida' else 'parcial' end);
end $$;

create or replace function public.pay_payable(p_token text, p_id uuid, p_method text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  if p_method not in ('efectivo', 'transferencia', 'tarjeta', 'cheque') then raise exception 'dato_invalido'; end if;
  update public.payables set paid_at = now(), paid_method = p_method where id = p_id and company_id = c.company_id and paid_at is null;
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('restock','adjust_stock','create_transfer','receive_transfer','cancel_transfer','save_supplier','save_purchase','send_purchase','cancel_purchase','receive_purchase','pay_payable')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;

-- ═════════ 0005_pin_unico.sql ═════════
-- 0005: el PIN de venta identifica a la persona por sí solo.
-- Cada PIN es único dentro de la empresa (del jefe): se escribe el PIN y el sistema sabe quién es.
-- Los intentos fallidos se cuentan por empresa (el equipo), no por persona, para que no se pueda adivinar PIN por PIN.

create table if not exists private.pin_guard (
  company_id uuid primary key references public.companies(id) on delete cascade,
  failed int not null default 0,
  locked_until timestamptz
);

-- ¿Algún otro integrante activo ya usa este PIN?
create or replace function private.pin_in_use(p_company uuid, p_pin text, p_except uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (
    select 1 from public.staff s join private.staff_pins p on p.staff_id = s.id
     where s.company_id = p_company and s.active and s.id is distinct from p_except
       and p.pin_hash is not null and crypt(p_pin, p.pin_hash) = p.pin_hash);
$$;

-- save_staff: igual que en 0002, pero rechaza un PIN que ya usa otra persona.
create or replace function public.save_staff(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.staff;
begin
  perform private.need_boss(c);
  if p_role not in ('admin', 'cashier', 'owner') then raise exception 'dato_invalido'; end if;
  if p_store_id is not null then
    if not exists (select 1 from public.stores where id = p_store_id and company_id = c.company_id) then raise exception 'bodega_invalida'; end if;
  end if;
  select * into ex from public.staff where id = p_id and company_id = c.company_id;
  if ex.id is null then
    if p_role = 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
    perform private.check_pin_format(p_pin);
    if private.pin_in_use(c.company_id, p_pin, null) then raise exception 'pin_en_uso'; end if;
    insert into public.staff(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.staff_pins(staff_id, pin_hash) values (p_id, crypt(p_pin, gen_salt('bf', 10)));
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if;
    update public.staff set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      perform private.check_pin_format(p_pin);
      if private.pin_in_use(c.company_id, p_pin, ex.id) then raise exception 'pin_en_uso'; end if;
      insert into private.staff_pins(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
      delete from private.staff_sessions where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

-- Entrar solo con el PIN: devuelve quién es y su token de turno. Sin nombre que elegir.
create or replace function public.staff_login_pin(p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  g private.pin_guard; s public.staff; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  insert into private.pin_guard(company_id) values (v_company) on conflict do nothing;
  select * into g from private.pin_guard where company_id = v_company for update;
  if g.locked_until is not null and g.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', g.locked_until);
  end if;

  select s2.* into s
    from public.staff s2 join private.staff_pins p on p.staff_id = s2.id
   where s2.company_id = v_company and s2.active and p.pin_hash is not null
     and crypt(coalesce(p_pin, ''), p.pin_hash) = p.pin_hash
     and (s2.store_id is null or p_store_id is null or s2.store_id = p_store_id)
   limit 1;

  if s.id is null then
    update private.pin_guard
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where company_id = v_company;
    return jsonb_build_object('ok', false, 'error', case when g.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - g.failed));
  end if;
  update private.pin_guard set failed = 0, locked_until = null where company_id = v_company;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.stores where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.stores where id = v_store and company_id = v_company and active) then v_store := null; end if;

  delete from private.staff_sessions where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.staff_sessions(token_hash, staff_id, company_id, store_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'name', s.name, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

revoke all on function public.staff_login_pin(text, uuid) from public, anon;
grant execute on function public.staff_login_pin(text, uuid) to authenticated;
revoke all on function public.save_staff(text, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.save_staff(text, uuid, text, text, uuid, text) to authenticated;
alter table private.pin_guard enable row level security;

-- ═════════ 0006_clave_jefe.sql ═════════
-- 0006: el jefe entra con CONTRASEÑA (mínimo 6 caracteres), no con PIN. Los vendedores siguen con PIN de 4 números.
-- Así un vendedor que vea el PIN de alguien no puede entrar al modo jefe. El PIN solo identifica a vendedores.

create or replace function private.check_password_format(p text) returns void language plpgsql as $$
begin if p is null or length(p) < 6 or length(p) > 72 then raise exception 'clave_invalida'; end if; end $$;

-- La unicidad de PIN aplica solo entre vendedores.
create or replace function private.pin_in_use(p_company uuid, p_pin text, p_except uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (
    select 1 from public.staff s join private.staff_pins p on p.staff_id = s.id
     where s.company_id = p_company and s.active and s.role = 'cashier' and s.id is distinct from p_except
       and p.pin_hash is not null and crypt(p_pin, p.pin_hash) = p.pin_hash);
$$;

create or replace function public.create_company(
  p_company text, p_store_id uuid, p_store text, p_comuna text, p_owner_name text, p_owner_pin text
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_company uuid; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select company_id into v_company from public.profiles where user_id = auth.uid();
  if v_company is not null then
    return jsonb_build_object('company_id', v_company, 'existing', true);
  end if;
  perform private.check_password_format(p_owner_pin);
  insert into public.companies(name) values (private.clean_text(p_company, 80)) returning id into v_company;
  insert into public.profiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.stores(id, company_id, name, comuna)
    values (p_store_id, v_company, private.clean_text(p_store, 80), private.clean_text(p_comuna, 60, false));
  insert into public.staff(id, company_id, store_id, name, role)
    values (gen_random_uuid(), v_company, null, private.clean_text(p_owner_name, 60), 'owner') returning id into v_owner;
  insert into private.staff_pins(staff_id, pin_hash) values (v_owner, crypt(p_owner_pin, gen_salt('bf', 10)));
  return jsonb_build_object('company_id', v_company, 'owner_id', v_owner);
end $$;

create or replace function public.save_staff(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.staff;
begin
  perform private.need_boss(c);
  if p_role not in ('admin', 'cashier', 'owner') then raise exception 'dato_invalido'; end if;
  if p_store_id is not null then
    if not exists (select 1 from public.stores where id = p_store_id and company_id = c.company_id) then raise exception 'bodega_invalida'; end if;
  end if;
  select * into ex from public.staff where id = p_id and company_id = c.company_id;
  if ex.id is null then
    if p_role = 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'cashier' then
      perform private.check_pin_format(p_pin);
      if private.pin_in_use(c.company_id, p_pin, null) then raise exception 'pin_en_uso'; end if;
    else
      perform private.check_password_format(p_pin);
    end if;
    insert into public.staff(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.staff_pins(staff_id, pin_hash) values (p_id, crypt(p_pin, gen_salt('bf', 10)));
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if;
    update public.staff set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      if ex.role = 'cashier' then
        perform private.check_pin_format(p_pin);
        if private.pin_in_use(c.company_id, p_pin, ex.id) then raise exception 'pin_en_uso'; end if;
      else
        perform private.check_password_format(p_pin);
      end if;
      insert into private.staff_pins(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
      delete from private.staff_sessions where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

create or replace function public.staff_login_pin(p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  g private.pin_guard; s public.staff; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  insert into private.pin_guard(company_id) values (v_company) on conflict do nothing;
  select * into g from private.pin_guard where company_id = v_company for update;
  if g.locked_until is not null and g.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', g.locked_until);
  end if;

  select s2.* into s
    from public.staff s2 join private.staff_pins p on p.staff_id = s2.id
   where s2.company_id = v_company and s2.active and s2.role = 'cashier' and p.pin_hash is not null
     and crypt(coalesce(p_pin, ''), p.pin_hash) = p.pin_hash
     and (s2.store_id is null or p_store_id is null or s2.store_id = p_store_id)
   limit 1;

  if s.id is null then
    update private.pin_guard
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where company_id = v_company;
    return jsonb_build_object('ok', false, 'error', case when g.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - g.failed));
  end if;
  update private.pin_guard set failed = 0, locked_until = null where company_id = v_company;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.stores where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.stores where id = v_store and company_id = v_company and active) then v_store := null; end if;

  delete from private.staff_sessions where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.staff_sessions(token_hash, staff_id, company_id, store_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'name', s.name, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;


revoke all on function public.staff_login_pin(text, uuid) from public, anon;
grant execute on function public.staff_login_pin(text, uuid) to authenticated;
revoke all on function public.save_staff(text, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.save_staff(text, uuid, text, text, uuid, text) to authenticated;
revoke all on function public.create_company(text, uuid, text, text, text, text) from public, anon;
grant execute on function public.create_company(text, uuid, text, text, text, text) to authenticated;

-- ═════════ 0007_jefe_pin_venta.sql ═════════
-- 0007: el jefe también tiene PIN de venta; la contraseña solo abre el modo administrador.
--  * Todos (jefe y vendedores) venden identificándose con su PIN único.
--  * La contraseña del jefe se guarda aparte (pass_hash) y es lo único que da permisos de administración.
--  * Cada sesión lleva `elevated`: solo las abiertas con contraseña pueden administrar (precios, equipo, compras, topes de descuento...).
--    Entrar con PIN, aunque sea el de un jefe, da los permisos de un vendedor.

alter table private.staff_pins alter column pin_hash drop not null;
alter table private.staff_pins add column if not exists pass_hash text;
-- Lo que hasta ahora era la clave del jefe pasa a ser su contraseña; su PIN de venta debe crearse de nuevo.
update private.staff_pins sp set pass_hash = sp.pin_hash, pin_hash = null
  from public.staff s where s.id = sp.staff_id and s.role in ('owner', 'admin') and sp.pass_hash is null;

alter table private.staff_sessions add column if not exists elevated boolean not null default false;
alter type private.ctx add attribute elevated boolean;

create or replace function private.session_ctx(p_token text) returns private.ctx
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r private.ctx;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select s.id, s.company_id, s.role, s.name, s.store_id, ss.elevated into r
    from private.staff_sessions ss
    join public.staff s on s.id = ss.staff_id and s.active
    join public.profiles p on p.company_id = ss.company_id and p.user_id = auth.uid()
   where ss.token_hash = encode(digest(coalesce(p_token, ''), 'sha256'), 'hex') and ss.expires_at > now();
  if r.staff_id is null then raise exception 'sesion_invalida'; end if;
  return r;
end $$;

create or replace function private.is_boss(c private.ctx) returns boolean language sql immutable as $$
  select c.role in ('owner', 'admin') and coalesce(c.elevated, false)
$$;
create or replace function private.need_boss(c private.ctx) returns void language plpgsql as $$
begin if not (c.role in ('owner', 'admin') and coalesce(c.elevated, false)) then raise exception 'sin_permiso'; end if; end $$;

-- El PIN es único entre todas las personas activas de la empresa (jefe incluido).
create or replace function private.pin_in_use(p_company uuid, p_pin text, p_except uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (
    select 1 from public.staff s join private.staff_pins p on p.staff_id = s.id
     where s.company_id = p_company and s.active and s.id is distinct from p_except
       and p.pin_hash is not null and crypt(p_pin, p.pin_hash) = p.pin_hash);
$$;

drop function if exists public.create_company(text, uuid, text, text, text, text);
create or replace function public.create_company(
  p_company text, p_store_id uuid, p_store text, p_comuna text, p_owner_name text, p_owner_pin text, p_owner_password text
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare v_company uuid; v_owner uuid;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select company_id into v_company from public.profiles where user_id = auth.uid();
  if v_company is not null then
    return jsonb_build_object('company_id', v_company, 'existing', true);
  end if;
  perform private.check_pin_format(p_owner_pin);
  perform private.check_password_format(p_owner_password);
  insert into public.companies(name) values (private.clean_text(p_company, 80)) returning id into v_company;
  insert into public.profiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.stores(id, company_id, name, comuna)
    values (p_store_id, v_company, private.clean_text(p_store, 80), private.clean_text(p_comuna, 60, false));
  insert into public.staff(id, company_id, store_id, name, role)
    values (gen_random_uuid(), v_company, null, private.clean_text(p_owner_name, 60), 'owner') returning id into v_owner;
  insert into private.staff_pins(staff_id, pin_hash, pass_hash)
    values (v_owner, crypt(p_owner_pin, gen_salt('bf', 10)), crypt(p_owner_password, gen_salt('bf', 10)));
  return jsonb_build_object('company_id', v_company, 'owner_id', v_owner);
end $$;

drop function if exists public.save_staff(text, uuid, text, text, uuid, text);
create or replace function public.save_staff(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null, p_password text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.staff; v_boss boolean := p_role in ('owner', 'admin');
begin
  perform private.need_boss(c);
  if p_role not in ('admin', 'cashier', 'owner') then raise exception 'dato_invalido'; end if;
  if p_store_id is not null then
    if not exists (select 1 from public.stores where id = p_store_id and company_id = c.company_id) then raise exception 'bodega_invalida'; end if;
  end if;
  select * into ex from public.staff where id = p_id and company_id = c.company_id;
  if ex.id is null then
    if p_role = 'owner' then raise exception 'sin_permiso'; end if;
    if p_role = 'admin' and c.role <> 'owner' then raise exception 'sin_permiso'; end if;
    perform private.check_pin_format(p_pin);
    if private.pin_in_use(c.company_id, p_pin, null) then raise exception 'pin_en_uso'; end if;
    if v_boss then perform private.check_password_format(p_password); end if;
    insert into public.staff(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.staff_pins(staff_id, pin_hash, pass_hash)
      values (p_id, crypt(p_pin, gen_salt('bf', 10)), case when v_boss then crypt(p_password, gen_salt('bf', 10)) end);
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if;
    update public.staff set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      perform private.check_pin_format(p_pin);
      if private.pin_in_use(c.company_id, p_pin, ex.id) then raise exception 'pin_en_uso'; end if;
      insert into private.staff_pins(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
    end if;
    if p_password is not null and p_password <> '' then
      if ex.role not in ('owner', 'admin') then raise exception 'dato_invalido'; end if;
      perform private.check_password_format(p_password);
      insert into private.staff_pins(staff_id, pass_hash) values (ex.id, crypt(p_password, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pass_hash = excluded.pass_hash, failed = 0, locked_until = null;
    end if;
    if (p_pin is not null and p_pin <> '') or (p_password is not null and p_password <> '') then
      delete from private.staff_sessions where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

create or replace function public.staff_login(p_staff_id uuid, p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  s public.staff; pin private.staff_pins; v_hash text; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  select * into s from public.staff where id = p_staff_id and company_id = v_company and active;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'pin_incorrecto'); end if;
  select * into pin from private.staff_pins where staff_id = s.id for update;
  if pin.locked_until is not null and pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', pin.locked_until);
  end if;
  v_hash := case when s.role in ('owner', 'admin') then pin.pass_hash else pin.pin_hash end;
  if v_hash is null or crypt(coalesce(p_pin, ''), v_hash) <> v_hash then
    update private.staff_pins
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where staff_id = s.id;
    return jsonb_build_object('ok', false, 'error', case when pin.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - pin.failed));
  end if;
  update private.staff_pins set failed = 0, locked_until = null where staff_id = s.id;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.stores where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.stores where id = v_store and company_id = v_company and active) then
    v_store := null;
  end if;

  delete from private.staff_sessions where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.staff_sessions(token_hash, staff_id, company_id, store_id, expires_at, elevated)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp, s.role in ('owner', 'admin'));
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

create or replace function public.staff_login_pin(p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.my_company_id();
  g private.pin_guard; s public.staff; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  insert into private.pin_guard(company_id) values (v_company) on conflict do nothing;
  select * into g from private.pin_guard where company_id = v_company for update;
  if g.locked_until is not null and g.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', g.locked_until);
  end if;

  select s2.* into s
    from public.staff s2 join private.staff_pins p on p.staff_id = s2.id
   where s2.company_id = v_company and s2.active and p.pin_hash is not null
     and crypt(coalesce(p_pin, ''), p.pin_hash) = p.pin_hash
     and (s2.store_id is null or p_store_id is null or s2.store_id = p_store_id)
   limit 1;

  if s.id is null then
    update private.pin_guard
       set failed = case when failed + 1 >= 5 then 0 else failed + 1 end,
           locked_until = case when failed + 1 >= 5 then now() + interval '5 minutes' else null end
     where company_id = v_company;
    return jsonb_build_object('ok', false, 'error', case when g.failed + 1 >= 5 then 'bloqueado' else 'pin_incorrecto' end,
                              'left', greatest(0, 4 - g.failed));
  end if;
  update private.pin_guard set failed = 0, locked_until = null where company_id = v_company;

  v_store := coalesce(s.store_id, p_store_id,
    (select id from public.stores where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.stores where id = v_store and company_id = v_company and active) then v_store := null; end if;

  delete from private.staff_sessions where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.staff_sessions(token_hash, staff_id, company_id, store_id, expires_at, elevated)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp, false);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'name', s.name, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;


revoke all on function public.staff_login(uuid, text, uuid) from public, anon;
grant execute on function public.staff_login(uuid, text, uuid) to authenticated;
revoke all on function public.staff_login_pin(text, uuid) from public, anon;
grant execute on function public.staff_login_pin(text, uuid) to authenticated;
revoke all on function public.create_company(text, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.create_company(text, uuid, text, text, text, text, text) to authenticated;
revoke all on function public.save_staff(text, uuid, text, text, uuid, text, text) from public, anon;
grant execute on function public.save_staff(text, uuid, text, text, uuid, text, text) to authenticated;
-- SYNTECH Bodega · 0008
-- 1) Las cuentas y bodegas nuevas las abre SYNTECH: los negocios envían una solicitud de contacto.
-- 2) Configuración por bodega (cupo máximo de fiado por defecto para clientes nuevos).
-- Los objetos nuevos se nombran en español.

-- ───────── Solicitudes de cuenta / bodega ─────────
create table if not exists public.solicitudes_cuenta (
  id uuid primary key default gen_random_uuid(),
  creada_en timestamptz not null default now(),
  tipo text not null check (tipo in ('cuenta_nueva', 'bodega_nueva', 'ayuda')),
  nombre text not null,
  negocio text not null,
  telefono text,
  correo text,
  mensaje text,
  estado text not null default 'nueva' check (estado in ('nueva', 'contactada', 'cerrada'))
);
alter table public.solicitudes_cuenta enable row level security;
-- Sin políticas: nadie la lee desde la app. SYNTECH las revisa en el panel de Supabase.
revoke all on public.solicitudes_cuenta from anon, authenticated;

-- Cualquiera puede enviar una solicitud (sin sesión). Se limita el volumen para evitar abuso.
create or replace function public.solicitar_contacto(p_tipo text, p_nombre text, p_negocio text, p_telefono text, p_correo text, p_mensaje text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
begin
  if p_tipo not in ('cuenta_nueva', 'bodega_nueva', 'ayuda') then raise exception 'dato_invalido'; end if;
  if coalesce(trim(p_telefono), '') = '' and coalesce(trim(p_correo), '') = '' then raise exception 'dato_invalido'; end if;
  if (select count(*) from public.solicitudes_cuenta where creada_en > now() - interval '1 hour') >= 30 then raise exception 'demasiadas_solicitudes'; end if;
  insert into public.solicitudes_cuenta(tipo, nombre, negocio, telefono, correo, mensaje)
    values (p_tipo, private.clean_text(p_nombre, 80), private.clean_text(p_negocio, 80),
            private.clean_text(p_telefono, 30, false), private.clean_text(p_correo, 120, false), private.clean_text(p_mensaje, 500, false));
end $$;
revoke all on function public.solicitar_contacto(text, text, text, text, text, text) from public;
grant execute on function public.solicitar_contacto(text, text, text, text, text, text) to anon, authenticated;

-- ───────── Configuración por bodega ─────────
alter table public.stores add column if not exists cupo_fiado_defecto int check (cupo_fiado_defecto is null or cupo_fiado_defecto >= 0); -- null = sin tope

create or replace function public.guardar_config_bodega(p_token text, p_store_id uuid, p_cupo_fiado_defecto int) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  if p_cupo_fiado_defecto is not null and (p_cupo_fiado_defecto < 0 or p_cupo_fiado_defecto > 100000000) then raise exception 'dato_invalido'; end if;
  perform private.check_store(c, p_store_id);
  update public.stores set cupo_fiado_defecto = p_cupo_fiado_defecto where id = p_store_id and company_id = c.company_id;
end $$;
revoke all on function public.guardar_config_bodega(text, uuid, int) from public, anon;
grant execute on function public.guardar_config_bodega(text, uuid, int) to authenticated;

-- Un cliente nuevo parte con el cupo por defecto de su bodega (si quien lo crea no es jefe o no indica uno).
create or replace function public.save_customer(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true, p_credit_limit int default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.customers;
begin
  if p_credit_limit is not null and (p_credit_limit < 0 or p_credit_limit > 100000000) then raise exception 'dato_invalido'; end if;
  select * into ex from public.customers where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.customers(id, company_id, store_id, name, phone, credit_limit)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false),
              coalesce(case when private.is_boss(c) then p_credit_limit end, (select cupo_fiado_defecto from public.stores where id = p_store_id)));
  else
    perform private.check_store(c, ex.store_id);
    update public.customers set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end,
           credit_limit = case when private.is_boss(c) then p_credit_limit else credit_limit end
     where id = ex.id;
  end if;
end $$;
