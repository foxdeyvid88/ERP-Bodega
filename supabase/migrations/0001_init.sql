-- Bodega · esquema inicial
-- Multi-empresa: cada fila lleva company_id y RLS solo deja ver la empresa del usuario autenticado (dueño).
-- Los cajeros NO son usuarios de Supabase Auth: se identifican con PIN dentro de la app (tabla equipo),
-- en un dispositivo que ya inició sesión con la cuenta del dueño.
-- Los ids los genera el cliente (uuid) para poder vender sin internet y sincronizar después (idempotente).

create extension if not exists pgcrypto;

-- ───────── Tablas ─────────
create table public.empresas (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.perfiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid not null references public.empresas(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table public.bodegas (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  name text not null,
  comuna text not null default '',
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.equipo (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid references public.bodegas(id) on delete set null, -- null = todas las bodegas
  name text not null,
  role text not null check (role in ('owner','admin','cashier')),
  pin_hash text not null,
  pin_salt text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.productos (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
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
create index on public.productos (store_id);
create unique index products_barcode_uq on public.productos (store_id, barcode) where barcode is not null and barcode <> '';

create table public.clientes (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  name text not null,
  phone text not null default '',
  debt integer not null default 0,
  last_notice_at timestamptz,
  active boolean not null default true,
  created_at timestamptz not null default now()
);
create index on public.clientes (store_id);

create table public.turnos_caja (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  staff_id uuid references public.equipo(id) on delete set null,
  staff_name text not null default '',
  opening_cash integer not null default 0,
  opened_at timestamptz not null default now(),
  closed_at timestamptz,
  expected_cash integer,
  counted_cash integer,
  note text not null default ''
);
create index on public.turnos_caja (store_id, opened_at desc);

create table public.ventas (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  shift_id uuid references public.turnos_caja(id) on delete set null,
  staff_id uuid references public.equipo(id) on delete set null,
  staff_name text not null default '',
  customer_id uuid references public.clientes(id) on delete set null,
  method text not null check (method in ('efectivo','tarjeta','transferencia','fiado')),
  total integer not null check (total >= 0),
  cash_received integer,
  voided boolean not null default false,
  created_at timestamptz not null default now()
);
create index on public.ventas (store_id, created_at desc);

create table public.ventas_detalle (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  sale_id uuid not null references public.ventas(id) on delete cascade,
  product_id uuid references public.productos(id) on delete set null,
  name text not null,
  qty numeric(12,3) not null check (qty > 0),
  price integer not null,
  cost integer not null default 0
);
create index on public.ventas_detalle (sale_id);

create table public.movimientos_fiado (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  customer_id uuid not null references public.clientes(id) on delete cascade,
  sale_id uuid references public.ventas(id) on delete cascade,
  shift_id uuid references public.turnos_caja(id) on delete set null,
  type text not null check (type in ('fiado','abono')),
  method text, -- método del abono: efectivo | transferencia | tarjeta
  amount integer not null check (amount > 0),
  detail text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);
create index on public.movimientos_fiado (customer_id, created_at desc);

create table public.movimientos_caja (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  shift_id uuid not null references public.turnos_caja(id) on delete cascade,
  type text not null check (type in ('retiro','gasto','ingreso')),
  amount integer not null check (amount > 0),
  note text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);

create table public.movimientos_stock (
  id uuid primary key,
  company_id uuid not null references public.empresas(id) on delete cascade,
  store_id uuid not null references public.bodegas(id) on delete cascade,
  product_id uuid not null references public.productos(id) on delete cascade,
  delta numeric(12,3) not null,
  reason text not null default 'ingreso', -- ingreso | ajuste
  note text not null default '',
  staff_name text not null default '',
  created_at timestamptz not null default now()
);

-- ───────── Seguridad (RLS) ─────────
create or replace function public.mi_empresa_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from public.perfiles where user_id = auth.uid()
$$;
revoke all on function public.mi_empresa_id() from public, anon;
grant execute on function public.mi_empresa_id() to authenticated;

alter table public.empresas enable row level security;
alter table public.perfiles enable row level security;
create policy companies_own on public.empresas for select to authenticated using (id = public.mi_empresa_id());
create policy companies_upd on public.empresas for update to authenticated using (id = public.mi_empresa_id()) with check (id = public.mi_empresa_id());
create policy profiles_own on public.perfiles for select to authenticated using (user_id = auth.uid());

do $$
declare t text;
begin
  foreach t in array array['bodegas','equipo','productos','clientes','turnos_caja','ventas','ventas_detalle','movimientos_fiado','movimientos_caja','movimientos_stock']
  loop
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy %I on public.%I for all to authenticated using (company_id = public.mi_empresa_id()) with check (company_id = public.mi_empresa_id())', t || '_company', t);
  end loop;
end $$;

-- ───────── Alta de empresa (primer inicio de sesión del dueño) ─────────
create or replace function public.crear_empresa(p_company text, p_store_id uuid, p_store text, p_comuna text)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_company uuid;
begin
  if auth.uid() is null then raise exception 'no autenticado'; end if;
  if exists (select 1 from public.perfiles where user_id = auth.uid()) then
    return (select company_id from public.perfiles where user_id = auth.uid());
  end if;
  insert into public.empresas(name) values (p_company) returning id into v_company;
  insert into public.perfiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.bodegas(id, company_id, name, comuna) values (p_store_id, v_company, p_store, coalesce(p_comuna, ''));
  return v_company;
end $$;
revoke all on function public.crear_empresa(text, uuid, text, text) from public, anon;
grant execute on function public.crear_empresa(text, uuid, text, text) to authenticated;

-- ───────── Efectos automáticos (stock y deuda), idempotentes porque el cliente inserta con on conflict do nothing ─────────
create or replace function public.disparador_stock_venta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.product_id is not null then
    update public.productos set stock = stock - new.qty where id = new.product_id and company_id = new.company_id;
  end if;
  return new;
end $$;
create trigger sale_items_stock after insert on public.ventas_detalle for each row execute function public.disparador_stock_venta();

create or replace function public.disparador_movimiento_stock() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.productos set stock = stock + new.delta where id = new.product_id and company_id = new.company_id;
  return new;
end $$;
create trigger stock_movements_apply after insert on public.movimientos_stock for each row execute function public.disparador_movimiento_stock();

create or replace function public.disparador_deuda_fiado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.clientes
     set debt = debt + case when new.type = 'fiado' then new.amount else -new.amount end
   where id = new.customer_id and company_id = new.company_id;
  return new;
end $$;
create trigger fiado_debt after insert on public.movimientos_fiado for each row execute function public.disparador_deuda_fiado();

-- Deshacer venta: devuelve stock y deshace el fiado asociado.
create or replace function public.disparador_anular_venta() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.voided and not old.voided then
    update public.productos p set stock = p.stock + i.qty
      from public.ventas_detalle i where i.sale_id = new.id and i.product_id = p.id and p.company_id = new.company_id;
    if new.method = 'fiado' and new.customer_id is not null then
      update public.clientes set debt = debt - new.total where id = new.customer_id and company_id = new.company_id;
      delete from public.movimientos_fiado where sale_id = new.id; -- el trigger de deuda solo corre en insert
    end if;
  end if;
  return new;
end $$;
create trigger sales_void after update of voided on public.ventas for each row execute function public.disparador_anular_venta();
