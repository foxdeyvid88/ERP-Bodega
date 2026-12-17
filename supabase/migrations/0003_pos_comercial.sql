-- SYNTECH Bodega · punto de venta avanzado y crédito de clientes
-- SKU, cupo de crédito por cliente, descuento, monto libre y pago mixto (varios medios en una venta).
-- Igual que en 0002: el servidor calcula precios y totales; el cliente solo dice qué producto, cuántos y cómo paga.

alter table public.productos add column if not exists sku text;
create unique index if not exists products_sku_uq on public.productos (store_id, sku) where sku is not null and sku <> '';

alter table public.clientes add column if not exists credit_limit int check (credit_limit is null or credit_limit >= 0); -- null = sin tope

alter table public.ventas add column if not exists subtotal int;
alter table public.ventas add column if not exists discount int not null default 0 check (discount >= 0);
alter table public.ventas drop constraint if exists ventas_method_check;
alter table public.ventas add constraint ventas_method_check check (method in ('efectivo','tarjeta','transferencia','fiado','mixto'));

create table if not exists public.ventas_pagos (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.empresas(id) on delete cascade,
  sale_id uuid not null references public.ventas(id) on delete cascade,
  method text not null check (method in ('efectivo','tarjeta','transferencia','fiado')),
  amount int not null check (amount > 0)
);
create index if not exists sale_payments_sale on public.ventas_pagos (sale_id);
alter table public.ventas_pagos enable row level security;
drop policy if exists sale_payments_select on public.ventas_pagos;
create policy sale_payments_select on public.ventas_pagos for select to authenticated using (company_id = public.mi_empresa_id());
revoke all on public.ventas_pagos from anon, authenticated;
grant select on public.ventas_pagos to authenticated;

-- Ventas ya existentes: un único pago por el total.
insert into public.ventas_pagos(company_id, sale_id, method, amount)
  select s.company_id, s.id, s.method, s.total from public.ventas s
   where s.total > 0 and s.method <> 'mixto' and not exists (select 1 from public.ventas_pagos p where p.sale_id = s.id);

-- ───────── Productos con SKU ─────────
drop function if exists public.guardar_producto(text, uuid, uuid, text, text, text, int, int, numeric, text, boolean, numeric);
create or replace function public.guardar_producto(
  p_token text, p_id uuid, p_store_id uuid, p_name text, p_unit text, p_barcode text,
  p_price int, p_cost int, p_min_stock numeric, p_icon text, p_active boolean, p_initial_stock numeric default 0, p_sku text default null
) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.productos;
  v_barcode text := nullif(btrim(coalesce(p_barcode, '')), ''); v_sku text := nullif(btrim(coalesce(p_sku, '')), '');
begin
  perform private.need_boss(c);
  if p_price is null or p_price < 0 or p_price > 10000000 or coalesce(p_cost, 0) < 0 or coalesce(p_cost, 0) > 10000000 then
    raise exception 'dato_invalido';
  end if;
  select * into ex from public.productos where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.productos(id, company_id, store_id, name, unit, barcode, sku, price, cost, stock, min_stock, icon, active)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_unit, 12, false), v_barcode, left(v_sku, 30),
              p_price, coalesce(p_cost, 0), greatest(coalesce(p_initial_stock, 0), 0), greatest(coalesce(p_min_stock, 0), 0),
              private.clean_text(coalesce(p_icon, 'generico'), 20), coalesce(p_active, true));
  else
    perform private.check_store(c, ex.store_id);
    update public.productos set name = private.clean_text(p_name, 80), unit = private.clean_text(p_unit, 12, false), barcode = v_barcode, sku = left(v_sku, 30),
           price = p_price, cost = coalesce(p_cost, 0), min_stock = greatest(coalesce(p_min_stock, 0), 0),
           icon = private.clean_text(coalesce(p_icon, ex.icon), 20), active = coalesce(p_active, ex.active)
     where id = ex.id;
  end if;
end $$;

-- ───────── Clientes con cupo de crédito ─────────
drop function if exists public.guardar_cliente(text, uuid, uuid, text, text, boolean);
create or replace function public.guardar_cliente(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true, p_credit_limit int default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.clientes;
begin
  if p_credit_limit is not null and (p_credit_limit < 0 or p_credit_limit > 100000000) then raise exception 'dato_invalido'; end if;
  select * into ex from public.clientes where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.clientes(id, company_id, store_id, name, phone, credit_limit)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false), case when private.is_boss(c) then p_credit_limit end);
  else
    perform private.check_store(c, ex.store_id);
    update public.clientes set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end,
           credit_limit = case when private.is_boss(c) then p_credit_limit else credit_limit end -- solo el jefe cambia el cupo
     where id = ex.id;
  end if;
end $$;

create or replace function public.registrar_fiado(p_token text, p_id uuid, p_customer_id uuid, p_amount int, p_detail text) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); cu public.clientes;
begin
  if p_amount is null or p_amount <= 0 or p_amount > 100000000 then raise exception 'dato_invalido'; end if;
  select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id and active for update;
  if cu.id is null then raise exception 'cliente_invalido'; end if;
  perform private.check_store(c, cu.store_id);
  if cu.credit_limit is not null and cu.debt + p_amount > cu.credit_limit then raise exception 'cupo_excedido'; end if;
  insert into public.movimientos_fiado(id, company_id, store_id, customer_id, shift_id, type, amount, detail, staff_name)
    values (p_id, c.company_id, cu.store_id, cu.id, private.open_shift_id(cu.store_id), 'fiado', p_amount, private.clean_text(p_detail, 200, false), c.name)
    on conflict (id) do nothing;
  if not found then return; end if;
  update public.clientes set debt = debt + p_amount where id = cu.id;
end $$;

-- ───────── Venta: monto libre, descuento y pago mixto ─────────
-- p_items: [{product_id, qty}] o monto libre {free:true, name, price, qty}
-- p_payments: [{method, amount}] cuya suma debe ser igual al total. p_cash_received: efectivo entregado por el cliente (para el vuelto).
-- Descuento: el jefe puede dar cualquiera; el vendedor hasta 10% del subtotal.
drop function if exists public.crear_venta(text, uuid, uuid, jsonb, text, int, uuid, timestamptz);
create or replace function public.crear_venta(
  p_token text, p_id uuid, p_store_id uuid, p_items jsonb, p_payments jsonb, p_discount int default 0,
  p_cash_received int default null, p_customer_id uuid default null, p_created_at timestamptz default null
) returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  c private.ctx := private.session_ctx(p_token); v_shift uuid; v_sub numeric := 0; v_total numeric; v_at timestamptz;
  cu public.clientes; r record; v_n int; v_paid numeric; v_cash numeric := 0; v_fiado numeric := 0; v_npay int; v_method text;
begin
  if exists (select 1 from public.ventas where id = p_id) then
    if not exists (select 1 from public.ventas where id = p_id and company_id = c.company_id) then raise exception 'id_en_uso'; end if;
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
  select count(*) into v_n from _lines l join public.productos p on p.id = l.product_id and p.company_id = c.company_id and p.store_id = p_store_id;
  if v_n <> (select count(*) from _lines) then raise exception 'producto_invalido'; end if;
  select coalesce(sum(round(p.price * l.qty)), 0) into v_sub from _lines l join public.productos p on p.id = l.product_id;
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
    select * into cu from public.clientes where id = p_customer_id and company_id = c.company_id and store_id = p_store_id and active for update;
    if cu.id is null then raise exception 'cliente_invalido'; end if;
    if cu.credit_limit is not null and cu.debt + v_fiado > cu.credit_limit then raise exception 'cupo_excedido'; end if;
  end if;

  select count(*) into v_npay from _pays;
  v_method := case when v_npay = 1 then (select method from _pays) else 'mixto' end;
  insert into public.ventas(id, company_id, store_id, shift_id, staff_id, staff_name, customer_id, method, subtotal, discount, total, cash_received, created_at)
    values (p_id, c.company_id, p_store_id, v_shift, c.staff_id, c.name, case when v_fiado > 0 then cu.id end, v_method, v_sub, p_discount, v_total,
            case when v_cash > 0 then p_cash_received end, v_at);
  insert into public.ventas_pagos(company_id, sale_id, method, amount) select c.company_id, p_id, method, amount from _pays;
  insert into public.ventas_detalle(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, p.id, p.name, l.qty, p.price, p.cost from _lines l join public.productos p on p.id = l.product_id;
  insert into public.ventas_detalle(id, company_id, sale_id, product_id, name, qty, price, cost)
    select gen_random_uuid(), c.company_id, p_id, null, name, qty, price, 0 from _free;
  for r in select product_id, qty from _lines loop
    update public.productos set stock = stock - r.qty where id = r.product_id;
  end loop;
  if v_fiado > 0 then
    insert into public.movimientos_fiado(id, company_id, store_id, customer_id, sale_id, shift_id, type, amount, detail, staff_name, created_at)
      values (gen_random_uuid(), c.company_id, p_store_id, cu.id, p_id, v_shift, 'fiado', v_fiado,
              (select left(string_agg(name, ', '), 200) from public.ventas_detalle where sale_id = p_id), c.name, v_at);
    update public.clientes set debt = debt + v_fiado where id = cu.id;
  end if;
  drop table _lines; drop table _free; drop table _pays;
  return jsonb_build_object('id', p_id, 'total', v_total);
end $$;

create or replace function public.anular_venta(p_token text, p_sale_id uuid) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); s public.ventas; v_fiado numeric;
begin
  select * into s from public.ventas where id = p_sale_id and company_id = c.company_id for update;
  if s.id is null then raise exception 'no_existe'; end if;
  if s.voided then return; end if;
  perform private.check_store(c, s.store_id);
  if not private.is_boss(c) then
    if s.staff_id is distinct from c.staff_id or s.shift_id is null
       or not exists (select 1 from public.turnos_caja where id = s.shift_id and closed_at is null) then
      raise exception 'sin_permiso';
    end if;
  end if;
  update public.productos p set stock = p.stock + i.qty from public.ventas_detalle i where i.sale_id = s.id and i.product_id = p.id;
  select coalesce(sum(amount), 0) into v_fiado from public.movimientos_fiado where sale_id = s.id and type = 'fiado';
  if v_fiado > 0 and s.customer_id is not null then
    update public.clientes set debt = debt - v_fiado where id = s.customer_id;
    delete from public.movimientos_fiado where sale_id = s.id;
  end if;
  update public.ventas set voided = true where id = s.id;
end $$;

-- Efectivo esperado: apertura + pagos en efectivo + abonos en efectivo + ingresos − retiros − gastos.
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
         + coalesce((select sum(p.amount) from public.ventas_pagos p join public.ventas s on s.id = p.sale_id
                      where s.shift_id = sh.id and not s.voided and p.method = 'efectivo'), 0)
         + coalesce((select sum(amount) from public.movimientos_fiado where shift_id = sh.id and type = 'abono' and method = 'efectivo'), 0)
         + coalesce((select sum(case type when 'ingreso' then amount else -amount end) from public.movimientos_caja where shift_id = sh.id), 0)
    into v_expected;
  update public.turnos_caja set closed_at = now(), expected_cash = v_expected, counted_cash = p_counted, note = private.clean_text(p_note, 300, false) where id = sh.id;
  return jsonb_build_object('expected', v_expected, 'difference', p_counted - v_expected);
end $$;

do $$
declare f record;
begin
  for f in select p.oid::regprocedure as sig from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('guardar_producto','guardar_cliente','registrar_fiado','crear_venta','anular_venta','cerrar_turno')
  loop
    execute format('revoke all on function %s from public, anon', f.sig);
    execute format('grant execute on function %s to authenticated', f.sig);
  end loop;
end $$;
