-- Prueba de humo de 0003 (pago mixto, descuento, monto libre, cupo). Ejecutar después de local_stub + 0001..0003 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000c1');
set role authenticated;
set request.jwt.sub = '00000000-0000-0000-0000-0000000000c1';
select public.crear_empresa('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave');
select id staff_id from public.equipo \gset
select public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.guardar_producto(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Pan','kg','',2000,1000,5,'pan',true,10,'PAN-001');
select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',10000);
select public.guardar_cliente(:'tok','50000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Juan','',true,5000);
-- subtotal 2*2000 + libre 1000 = 5000, desc 500 → 4500 = efectivo 2000 + tarjeta 1500 + fiado 1000
select 'mixed sale', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',
  '[{"product_id":"30000000-0000-0000-0000-000000000001","qty":2},{"free":true,"name":"Varios","price":1000,"qty":1}]',
  '[{"method":"efectivo","amount":2000},{"method":"tarjeta","amount":1500},{"method":"fiado","amount":1000}]',500,5000,'50000000-0000-0000-0000-000000000001');
select 'EXPECT stock 8, debt 1000', (select stock from public.productos), (select debt from public.clientes);
select 'sale', method, subtotal, discount, total, cash_received from public.ventas;
select 'payments', count(*), sum(amount) from public.ventas_pagos;
select 'EXPECT ERROR pago_no_cuadra'; select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":1}]');
select 'EXPECT ERROR cupo_excedido'; select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":3}]','[{"method":"fiado","amount":6000}]',0,null,'50000000-0000-0000-0000-000000000001');
select 'EXPECT ERROR descuento_invalido'; select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":1}]',2000);
select 'retry', public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":1}]','[{"method":"efectivo","amount":2000}]');
select 'close expected 12000 (10000+2000)', public.cerrar_turno(:'tok','40000000-0000-0000-0000-000000000001',12000,'');
select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',0);
select 'void', public.anular_venta(:'tok','20000000-0000-0000-0000-000000000001');
select 'EXPECT stock 10, debt 0', (select stock from public.productos), (select debt from public.clientes);
