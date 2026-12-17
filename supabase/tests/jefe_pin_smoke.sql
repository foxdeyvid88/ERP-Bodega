-- Prueba de 0007. Ejecutar tras local_stub + 0001..0007 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000a1';
select public.crear_empresa('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave') ->> 'company_id' c \gset
select id staff_id from public.equipo \gset
select 'EXPECT ok con contraseña', public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'ok';
select 'EXPECT incorrecto: el PIN no abre modo jefe', public.ingresar_con_clave(:'staff_id','1234') ->> 'error';
select public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000001','Matías','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'EXPECT ERROR pin_en_uso (el PIN del jefe)'; select public.guardar_integrante(:'tok','50000000-0000-0000-0000-000000000002','Camila','cashier','10000000-0000-0000-0000-000000000001','1234');
select public.guardar_producto(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1000,700,5,'leche',true,10,'LEC-001');
select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',0);
-- el jefe vende con su PIN
select public.ingresar_con_pin('1234') ->> 'token' ptok \gset
select 'EXPECT Rosa/owner por PIN', public.ingresar_con_pin('1234') ->> 'name', public.ingresar_con_pin('1234') ->> 'role';
select 'EXPECT venta con PIN de jefe ok', public.crear_venta(:'ptok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":1000}]') ->> 'id' is not null;
select 'EXPECT ERROR descuento_no_permitido (PIN de jefe = permisos de vendedor)'; select public.crear_venta(:'ptok','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":500}]',500);
select 'EXPECT ERROR sin_permiso (crear usuario con token de PIN)'; select public.guardar_integrante(:'ptok','50000000-0000-0000-0000-000000000003','Pedro','cashier',null,'7777');
select 'EXPECT ERROR sin_permiso (cambiar precio con token de PIN)'; select public.guardar_producto(:'ptok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1,1,5,'leche',true,0,'LEC-001');
select 'EXPECT descuento 50% ok con contraseña', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":500}]',500) ->> 'id' is not null;
