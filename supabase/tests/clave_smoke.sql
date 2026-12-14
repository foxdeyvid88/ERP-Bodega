-- Prueba de 0006. Ejecutar tras local_stub + 0001..0006 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000f1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000f1';
select 'EXPECT ERROR clave_invalida (PIN de 4 como clave de jefe)'; select public.create_company('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234');
select public.create_company('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','rosa-2026') ->> 'company_id' c \gset
select id staff_id from public.staff \gset
select 'EXPECT ok con contraseña', public.staff_login(:'staff_id','rosa-2026') ->> 'ok';
select 'EXPECT pin_incorrecto con otra clave', public.staff_login(:'staff_id','1234') ->> 'error';
select public.staff_login(:'staff_id','rosa-2026') ->> 'token' tok \gset
select public.save_staff(:'tok','50000000-0000-0000-0000-000000000001','Matías','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'EXPECT ERROR clave_invalida (jefe adicional con PIN)'; select public.save_staff(:'tok','50000000-0000-0000-0000-000000000009','Luis','admin',null,'4321');
select public.save_staff(:'tok','50000000-0000-0000-0000-000000000009','Luis','admin',null,'luis-clave');
select 'EXPECT Matías por PIN', public.staff_login_pin('1111') ->> 'name';
select 'EXPECT pin_incorrecto: la clave del jefe no entra por PIN', public.staff_login_pin('rosa-2026') ->> 'error';
select 'EXPECT dos jefes pueden repetir clave', public.save_staff(:'tok','50000000-0000-0000-0000-000000000008','Ana','admin',null,'luis-clave') is not null;
