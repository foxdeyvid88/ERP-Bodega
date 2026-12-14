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
