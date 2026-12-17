-- 0007: el jefe también tiene PIN de venta; la contraseña solo abre el modo administrador.
--  * Todos (jefe y vendedores) venden identificándose con su PIN único.
--  * La contraseña del jefe se guarda aparte (pass_hash) y es lo único que da permisos de administración.
--  * Cada sesión lleva `elevated`: solo las abiertas con contraseña pueden administrar (precios, equipo, compras, topes de descuento...).
--    Entrar con PIN, aunque sea el de un jefe, da los permisos de un vendedor.

alter table private.pines_equipo alter column pin_hash drop not null;
alter table private.pines_equipo add column if not exists pass_hash text;
-- Lo que hasta ahora era la clave del jefe pasa a ser su contraseña; su PIN de venta debe crearse de nuevo.
update private.pines_equipo sp set pass_hash = sp.pin_hash, pin_hash = null
  from public.equipo s where s.id = sp.staff_id and s.role in ('owner', 'admin') and sp.pass_hash is null;

alter table private.sesiones_equipo add column if not exists elevated boolean not null default false;
alter type private.ctx add attribute elevated boolean;

create or replace function private.session_ctx(p_token text) returns private.ctx
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare r private.ctx;
begin
  if auth.uid() is null then raise exception 'no_autenticado'; end if;
  select s.id, s.company_id, s.role, s.name, s.store_id, ss.elevated into r
    from private.sesiones_equipo ss
    join public.equipo s on s.id = ss.staff_id and s.active
    join public.perfiles p on p.company_id = ss.company_id and p.user_id = auth.uid()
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
    select 1 from public.equipo s join private.pines_equipo p on p.staff_id = s.id
     where s.company_id = p_company and s.active and s.id is distinct from p_except
       and p.pin_hash is not null and crypt(p_pin, p.pin_hash) = p.pin_hash);
$$;

drop function if exists public.crear_empresa(text, uuid, text, text, text, text);
create or replace function public.crear_empresa(
  p_company text, p_store_id uuid, p_store text, p_comuna text, p_owner_name text, p_owner_pin text, p_owner_password text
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
  perform private.check_password_format(p_owner_password);
  insert into public.empresas(name) values (private.clean_text(p_company, 80)) returning id into v_company;
  insert into public.perfiles(user_id, company_id) values (auth.uid(), v_company);
  insert into public.bodegas(id, company_id, name, comuna)
    values (p_store_id, v_company, private.clean_text(p_store, 80), private.clean_text(p_comuna, 60, false));
  insert into public.equipo(id, company_id, store_id, name, role)
    values (gen_random_uuid(), v_company, null, private.clean_text(p_owner_name, 60), 'owner') returning id into v_owner;
  insert into private.pines_equipo(staff_id, pin_hash, pass_hash)
    values (v_owner, crypt(p_owner_pin, gen_salt('bf', 10)), crypt(p_owner_password, gen_salt('bf', 10)));
  return jsonb_build_object('company_id', v_company, 'owner_id', v_owner);
end $$;

drop function if exists public.guardar_integrante(text, uuid, text, text, uuid, text);
create or replace function public.guardar_integrante(p_token text, p_id uuid, p_name text, p_role text, p_store_id uuid, p_pin text default null, p_password text default null)
returns void
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare c private.ctx := private.session_ctx(p_token); ex public.equipo; v_boss boolean := p_role in ('owner', 'admin');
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
    if private.pin_in_use(c.company_id, p_pin, null) then raise exception 'pin_en_uso'; end if;
    if v_boss then perform private.check_password_format(p_password); end if;
    insert into public.equipo(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.pines_equipo(staff_id, pin_hash, pass_hash)
      values (p_id, crypt(p_pin, gen_salt('bf', 10)), case when v_boss then crypt(p_password, gen_salt('bf', 10)) end);
  else
    if ex.role = 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if ex.role = 'admin' and c.role <> 'owner' and c.staff_id <> ex.id then raise exception 'sin_permiso'; end if;
    if p_role <> ex.role then raise exception 'sin_permiso'; end if;
    update public.equipo set name = private.clean_text(p_name, 60),
           store_id = case when ex.role = 'cashier' then p_store_id else ex.store_id end
     where id = ex.id;
    if p_pin is not null and p_pin <> '' then
      perform private.check_pin_format(p_pin);
      if private.pin_in_use(c.company_id, p_pin, ex.id) then raise exception 'pin_en_uso'; end if;
      insert into private.pines_equipo(staff_id, pin_hash) values (ex.id, crypt(p_pin, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pin_hash = excluded.pin_hash, failed = 0, locked_until = null;
    end if;
    if p_password is not null and p_password <> '' then
      if ex.role not in ('owner', 'admin') then raise exception 'dato_invalido'; end if;
      perform private.check_password_format(p_password);
      insert into private.pines_equipo(staff_id, pass_hash) values (ex.id, crypt(p_password, gen_salt('bf', 10)))
        on conflict (staff_id) do update set pass_hash = excluded.pass_hash, failed = 0, locked_until = null;
    end if;
    if (p_pin is not null and p_pin <> '') or (p_password is not null and p_password <> '') then
      delete from private.sesiones_equipo where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

create or replace function public.ingresar_con_clave(p_staff_id uuid, p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.mi_empresa_id();
  s public.equipo; pin private.pines_equipo; v_hash text; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  select * into s from public.equipo where id = p_staff_id and company_id = v_company and active;
  if s.id is null then return jsonb_build_object('ok', false, 'error', 'pin_incorrecto'); end if;
  select * into pin from private.pines_equipo where staff_id = s.id for update;
  if pin.locked_until is not null and pin.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', pin.locked_until);
  end if;
  v_hash := case when s.role in ('owner', 'admin') then pin.pass_hash else pin.pin_hash end;
  if v_hash is null or crypt(coalesce(p_pin, ''), v_hash) <> v_hash then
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
  insert into private.sesiones_equipo(token_hash, staff_id, company_id, store_id, expires_at, elevated)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp, s.role in ('owner', 'admin'));
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

create or replace function public.ingresar_con_pin(p_pin text, p_store_id uuid default null)
returns jsonb
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_company uuid := public.mi_empresa_id();
  g private.pin_guard; s public.equipo; v_store uuid; v_token text; v_exp timestamptz := now() + interval '16 hours';
begin
  if auth.uid() is null or v_company is null then raise exception 'no_autenticado'; end if;
  insert into private.pin_guard(company_id) values (v_company) on conflict do nothing;
  select * into g from private.pin_guard where company_id = v_company for update;
  if g.locked_until is not null and g.locked_until > now() then
    return jsonb_build_object('ok', false, 'error', 'bloqueado', 'until', g.locked_until);
  end if;

  select s2.* into s
    from public.equipo s2 join private.pines_equipo p on p.staff_id = s2.id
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
    (select id from public.bodegas where company_id = v_company and active order by created_at limit 1));
  if s.store_id is not null then v_store := s.store_id; end if;
  if not exists (select 1 from public.bodegas where id = v_store and company_id = v_company and active) then v_store := null; end if;

  delete from private.sesiones_equipo where staff_id = s.id and expires_at < now();
  v_token := encode(gen_random_bytes(32), 'hex');
  insert into private.sesiones_equipo(token_hash, staff_id, company_id, store_id, expires_at, elevated)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp, false);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'name', s.name, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;


revoke all on function public.ingresar_con_clave(uuid, text, uuid) from public, anon;
grant execute on function public.ingresar_con_clave(uuid, text, uuid) to authenticated;
revoke all on function public.ingresar_con_pin(text, uuid) from public, anon;
grant execute on function public.ingresar_con_pin(text, uuid) to authenticated;
revoke all on function public.crear_empresa(text, uuid, text, text, text, text, text) from public, anon;
grant execute on function public.crear_empresa(text, uuid, text, text, text, text, text) to authenticated;
revoke all on function public.guardar_integrante(text, uuid, text, text, uuid, text, text) from public, anon;
grant execute on function public.guardar_integrante(text, uuid, text, text, uuid, text, text) to authenticated;
