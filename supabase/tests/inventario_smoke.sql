-- Prueba de humo de 0004. Ejecutar tras local_stub + 0001..0004 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000d1';
select public.crear_empresa('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave') ->> 'company_id' c \gset
select id staff_id from public.equipo \gset
select public.ingresar_con_clave(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.agregar_bodega(:'tok','10000000-0000-0000-0000-000000000002','Norte','Huechuraba');
select public.guardar_producto(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1000,700,5,'leche',true,10,'LEC-001');
select public.abrir_turno(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',0);
-- lote con vencimiento y consumo FEFO por venta
select public.ingresar_stock(:'tok','a0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',6,650,'prov','L1','2026-12-20');
select public.ingresar_stock(:'tok','a0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',6,650,'prov','L2','2027-03-01');
select 'EXPECT lotes 6/6 y stock 22', (select string_agg(lot_code||':'||qty_remaining, ',' order by lot_code) from public.lotes_producto), (select stock from public.productos);
select public.crear_venta(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":8}]','[{"method":"efectivo","amount":8000}]');
select 'EXPECT L1:0,L2:4 stock 14', (select string_agg(lot_code||':'||qty_remaining, ',' order by lot_code) from public.lotes_producto), (select stock from public.productos);
-- mermas: motivo obligatorio
select 'EXPECT ERROR (sin motivo)'; select public.ajustar_stock(:'tok','b0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',-1,'merma','');
select public.ajustar_stock(:'tok','b0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',-2,'merma','vencida');
select 'EXPECT stock 12', (select stock from public.productos);
-- traspaso: origen -5, destino crea producto
select 'transfer', public.crear_traspaso(:'tok','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":5}]','reposición');
select 'EXPECT ERROR stock_insuficiente'; select public.crear_traspaso(:'tok','c0000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":99}]','');
select public.recibir_traspaso(:'tok','c0000000-0000-0000-0000-000000000001');
select public.recibir_traspaso(:'tok','c0000000-0000-0000-0000-000000000001'); -- idempotente
select 'EXPECT origen 7, destino 5', store_id::text like '%1' as origen, stock from public.productos order by store_id;
select 'kardex', reason, delta, ref from public.movimientos_stock order by created_at;
-- compras
select public.guardar_proveedor(:'tok','d0000000-0000-0000-0000-000000000001','Distribuidora','76.000.000-0','','',30,true);
select 'po', public.guardar_compra(:'tok','e0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":20,"unit_cost":600}]',null,'',true);
select id item_id from public.ordenes_compra_detalle \gset
select 'partial', public.recibir_compra(:'tok','f0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":12,"lot":"L3","expires_on":"2027-01-01"}]',:'item_id')::jsonb);
select 'EXPECT ERROR recepcion_excede'; select public.recibir_compra(:'tok','f0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":9}]',:'item_id')::jsonb);
select 'full', public.recibir_compra(:'tok','f0000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":8}]',:'item_id')::jsonb);
select 'EXPECT recibida, stock 7+20=27, cost 600', (select status from public.ordenes_compra), (select stock from public.productos where store_id='10000000-0000-0000-0000-000000000001'), (select cost from public.productos where store_id='10000000-0000-0000-0000-000000000001');
select 'cuentas_por_pagar', amount, due_on - current_date as dias from public.cuentas_por_pagar order by amount;
select public.pagar_cuenta(:'tok','f0000000-0000-0000-0000-000000000001','transferencia');
select 'EXPECT paid 1', count(*) from public.cuentas_por_pagar where paid_at is not null;
select 'EXPECT ERROR direct update denied'; update public.movimientos_stock set delta = 999;
