-- 0005: el PIN de venta identifica a la persona por sí solo.
-- Cada PIN es único dentro de la empresa (del jefe): se escribe el PIN y el sistema sabe quién es.
-- Los intentos fallidos se cuentan por empresa (el equipo), no por persona, para que no se pueda adivinar PIN por PIN.

create table if not exists private.pin_guard (
  company_id uuid primary key references public.empresas(id) on delete cascade,
  failed int not null default 0,
  locked_until timestamptz
);

-- ¿Algún otro integrante activo ya usa este PIN?
create or replace function private.pin_in_use(p_company uuid, p_pin text, p_except uuid) returns boolean
language sql stable security definer set search_path = public, extensions, pg_temp as $$
  select exists (
    select 1 from public.equipo s join private.pines_equipo p on p.staff_id = s.id
     where s.company_id = p_company and s.active and s.id is distinct from p_except
       and p.pin_hash is not null and crypt(p_pin, p.pin_hash) = p.pin_hash);
$$;

-- guardar_integrante: igual que en 0002, pero rechaza un PIN que ya usa otra persona.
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
    if private.pin_in_use(c.company_id, p_pin, null) then raise exception 'pin_en_uso'; end if;
    insert into public.equipo(id, company_id, store_id, name, role)
      values (p_id, c.company_id, case when p_role = 'cashier' then p_store_id else null end, private.clean_text(p_name, 60), p_role);
    insert into private.pines_equipo(staff_id, pin_hash) values (p_id, crypt(p_pin, gen_salt('bf', 10)));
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
      delete from private.sesiones_equipo where staff_id = ex.id and staff_id <> c.staff_id;
    end if;
  end if;
end $$;

-- Entrar solo con el PIN: devuelve quién es y su token de turno. Sin nombre que elegir.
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
  insert into private.sesiones_equipo(token_hash, staff_id, company_id, store_id, expires_at)
    values (encode(digest(v_token, 'sha256'), 'hex'), s.id, v_company, v_store, v_exp);
  return jsonb_build_object('ok', true, 'token', v_token, 'staff_id', s.id, 'name', s.name, 'role', s.role, 'store_id', v_store, 'expires_at', v_exp);
end $$;

revoke all on function public.ingresar_con_pin(text, uuid) from public, anon;
grant execute on function public.ingresar_con_pin(text, uuid) to authenticated;
revoke all on function public.guardar_integrante(text, uuid, text, text, uuid, text) from public, anon;
grant execute on function public.guardar_integrante(text, uuid, text, text, uuid, text) to authenticated;
alter table private.pin_guard enable row level security;
