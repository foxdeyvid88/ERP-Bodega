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
alter table public.bodegas add column if not exists cupo_fiado_defecto int check (cupo_fiado_defecto is null or cupo_fiado_defecto >= 0); -- null = sin tope

create or replace function public.guardar_config_bodega(p_token text, p_store_id uuid, p_cupo_fiado_defecto int) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token);
begin
  perform private.need_boss(c);
  if p_cupo_fiado_defecto is not null and (p_cupo_fiado_defecto < 0 or p_cupo_fiado_defecto > 100000000) then raise exception 'dato_invalido'; end if;
  perform private.check_store(c, p_store_id);
  update public.bodegas set cupo_fiado_defecto = p_cupo_fiado_defecto where id = p_store_id and company_id = c.company_id;
end $$;
revoke all on function public.guardar_config_bodega(text, uuid, int) from public, anon;
grant execute on function public.guardar_config_bodega(text, uuid, int) to authenticated;

-- Un cliente nuevo parte con el cupo por defecto de su bodega (si quien lo crea no es jefe o no indica uno).
create or replace function public.guardar_cliente(p_token text, p_id uuid, p_store_id uuid, p_name text, p_phone text, p_active boolean default true, p_credit_limit int default null) returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.clientes;
begin
  if p_credit_limit is not null and (p_credit_limit < 0 or p_credit_limit > 100000000) then raise exception 'dato_invalido'; end if;
  select * into ex from public.clientes where id = p_id and company_id = c.company_id;
  if ex.id is null then
    perform private.check_store(c, p_store_id);
    insert into public.clientes(id, company_id, store_id, name, phone, credit_limit)
      values (p_id, c.company_id, p_store_id, private.clean_text(p_name, 80), private.clean_text(p_phone, 30, false),
              coalesce(case when private.is_boss(c) then p_credit_limit end, (select cupo_fiado_defecto from public.bodegas where id = p_store_id)));
  else
    perform private.check_store(c, ex.store_id);
    update public.clientes set name = private.clean_text(p_name, 80), phone = private.clean_text(p_phone, 30, false),
           active = case when private.is_boss(c) then coalesce(p_active, active) else active end,
           credit_limit = case when private.is_boss(c) then p_credit_limit else credit_limit end
     where id = ex.id;
  end if;
end $$;
