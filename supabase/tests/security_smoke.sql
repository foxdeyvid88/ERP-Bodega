-- Prueba de humo de seguridad. Requiere roles anon/authenticated y auth.uid() (Supabase o un stub local). Se espera ver "ERROR" en las líneas marcadas como denegadas.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000a1'),('00000000-0000-0000-0000-0000000000b2');
set role authenticated;
set request.jwt.sub = '00000000-0000-0000-0000-0000000000a1';
select 'crear_empresa', public.crear_empresa('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave');
select 'direct insert denied'; insert into public.productos(id,company_id,store_id,name,price) values (gen_random_uuid(), public.mi_empresa_id(),'10000000-0000-0000-0000-000000000001','x',1);
select 'pins hidden', count(*) from information_schema.columns where table_name='equipo' and column_name like 'pin%';
select 'private denied'; select * from private.pines_equipo;
select id staff_id from public.equipo \gset
select 'bad pin', public.ingresar_con_clave(:'staff_id','0000');
select 'login', public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'ok' ok, public.ingresar_con_clave(:'staff_id','1234') ->> 'role' as role;
select public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'token' tok \gset
select 'sale before shift'; select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[]','efectivo');
select public.guardar_producto(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Pan','kg','',2400,1300,5,'pan',true,10);
select public.guardar_producto(:'tok','30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','Leche','unid.','',1000,700,5,'leche',true,10);
select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',20000);
select 'double open'; select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',1);
select 'sale', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
  '[{"product_id":"30000000-0000-0000-0000-000000000001","qty":2},{"product_id":"30000000-0000-0000-0000-000000000002","qty":1},{"product_id":"30000000-0000-0000-0000-000000000002","qty":1}]','efectivo',10000);
select 'retry sale', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":2}]','efectivo');
select 'cash short'; select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":2}]','efectivo',100);
select 'stock', name, stock from public.productos order by name;
select public.guardar_cliente(:'tok','50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Juan','');
select 'fiado sale', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','fiado',null,'50000000-0000-0000-0000-000000000001');
select 'debt', debt from public.clientes;
select public.registrar_abono(:'tok','60000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000001',999999,'efectivo');
select 'debt after abono', debt from public.clientes;
select public.registrar_movimiento_caja(:'tok','70000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-000000000001','gasto',500,'bolsas');
select 'void', public.anular_venta(:'tok','20000000-0000-0000-0000-000000000002');
select 'close', public.cerrar_turno(:'tok','40000000-0000-0000-0000-000000000001',24000,'ok');
-- cajero
select public.guardar_integrante(:'tok','80000000-0000-0000-0000-000000000001','Matías','cashier','10000000-0000-0000-0000-000000000001','1111');
select 'cashier login', public.ingresar_con_clave('80000000-0000-0000-0000-000000000001','1111') ->> 'token' ctok \gset
select public.ingresar_con_clave('80000000-0000-0000-0000-000000000001','1111') ->> 'token' ctok \gset
select 'cashier cant create product'; select public.guardar_producto(:'ctok','30000000-0000-0000-0000-000000000009','10000000-0000-0000-0000-000000000001','Hack','u','',1,1,0,'x',true,0);
select 'cashier cant add equipo'; select public.guardar_integrante(:'ctok','80000000-0000-0000-0000-000000000009','X','admin',null,'9999');
select 'bad token'; select public.agregar_bodega('deadbeef','90000000-0000-0000-0000-000000000001','S','c');
select 'lockout'; select public.ingresar_con_clave('80000000-0000-0000-0000-000000000001','0'||g) from generate_series(1,6) g;
select 'locked even w/ right pin', public.ingresar_con_clave('80000000-0000-0000-0000-000000000001','1111');
-- otra empresa
set request.jwt.sub = '00000000-0000-0000-0000-0000000000b2';
select public.crear_empresa('Otra','10000000-0000-0000-0000-000000000002','S2','x','Ana','4321','otra-clave') ;
select 'other sees', count(*) from public.productos;
select 'other uses rosa token'; select public.agregar_bodega(:'tok','90000000-0000-0000-0000-000000000002','S','c');
reset role;
select 'final shift', expected_cash, counted_cash from public.turnos_caja;
