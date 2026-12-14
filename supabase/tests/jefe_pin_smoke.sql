-- Prueba de 0007. Ejecutar tras local_stub + 0001..0007 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000a1';
select public.create_company('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave') ->> 'company_id' c \gset
select id staff_id from public.staff \gset
select 'EXPECT ok con contraseña', public.staff_login(:'staff_id','jefe-clave') ->> 'ok';
select 'EXPECT incorrecto: el PIN no abre modo jefe', public.staff_login(:'staff_id','jefe-clave') ->> 'error';
select public.staff_login(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.save_staff(:'tok','50000000-0000-0000-0000-000000000001','Matías','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'EXPECT ERROR pin_en_uso (el PIN del jefe)'; select public.save_staff(:'tok','50000000-0000-0000-0000-000000000002','Camila','cashier','10000000-0000-0000-0000-000000000001','1234');
select public.save_product(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1000,700,5,'leche',true,10,'LEC-001');
select public.open_shift(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',0);
-- el jefe vende con su PIN
select public.staff_login_pin('1234') ->> 'token' ptok \gset
select 'EXPECT Rosa/owner por PIN', public.staff_login_pin('1234') ->> 'name', public.staff_login_pin('1234') ->> 'role';
select 'EXPECT venta con PIN de jefe ok', public.create_sale(:'ptok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":1000}]') ->> 'id' is not null;
select 'EXPECT ERROR descuento_no_permitido (PIN de jefe = permisos de vendedor)'; select public.create_sale(:'ptok','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":500}]',500);
select 'EXPECT ERROR sin_permiso (crear usuario con token de PIN)'; select public.save_staff(:'ptok','50000000-0000-0000-0000-000000000003','Pedro','cashier',null,'7777');
select 'EXPECT ERROR sin_permiso (cambiar precio con token de PIN)'; select public.save_product(:'ptok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1,1,5,'leche',true,0,'LEC-001');
select 'EXPECT descuento 50% ok con contraseña', public.create_sale(:'tok','20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":500}]',500) ->> 'id' is not null;
