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
