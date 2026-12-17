-- Prueba de 0005. Ejecutar tras local_stub + 0001..0005 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000e1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000e1';
select public.crear_empresa('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave') ->> 'company_id' c \gset
select id staff_id from public.equipo \gset
select public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000001','Matías','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'EXPECT ERROR pin_en_uso'; select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000002','Camila','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'EXPECT ERROR pin_en_uso (jefe)'; select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000003','Pedro','cashier',null,'1234');
select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000002','Camila','cashier','10000000-0000-0000-0000-000000000001','2222');
select 'EXPECT Matías/cashier', public.ingresar_con_pin('1111') ->> 'name', public.ingresar_con_pin('1111') ->> 'role';
select 'EXPECT Rosa/owner', public.ingresar_con_pin('1234') ->> 'name', public.ingresar_con_pin('1234') ->> 'role';
select 'EXPECT pin_incorrecto left 4', public.ingresar_con_pin('9999') ->> 'error', public.ingresar_con_pin('9998') ->> 'left';
select 'EXPECT ok tras acierto (reinicia contador)', public.ingresar_con_pin('2222') ->> 'ok';
select 'EXPECT 5to intento bloquea', (select string_agg(public.ingresar_con_pin('000'||i) ->> 'error', ',') from generate_series(1,5) i);
select 'EXPECT bloqueado aun con PIN bueno', public.ingresar_con_pin('1111') ->> 'error';
