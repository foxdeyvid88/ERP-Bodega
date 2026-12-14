-- Prueba de humo de 0004. Ejecutar tras local_stub + 0001..0004 en una base vacía.
\set ON_ERROR_STOP off
insert into auth.users values ('00000000-0000-0000-0000-0000000000d1');
set role authenticated; set request.jwt.sub = '00000000-0000-0000-0000-0000000000d1';
select public.create_company('Rosa','10000000-0000-0000-0000-000000000001','Centro','Stgo','Rosa','1234','jefe-clave') ->> 'company_id' c \gset
select id staff_id from public.staff \gset
select public.staff_login(:'staff_id','jefe-clave') ->> 'token' tok \gset
select public.add_store(:'tok','10000000-0000-0000-0000-000000000002','Norte','Huechuraba');
select public.save_product(:'tok','30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Leche','unid.','',1000,700,5,'leche',true,10,'LEC-001');
select public.open_shift(:'tok','40000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',0);
-- lote con vencimiento y consumo FEFO por venta
select public.restock(:'tok','a0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',6,650,'prov','L1','2026-12-20');
select public.restock(:'tok','a0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',6,650,'prov','L2','2027-03-01');
select 'EXPECT lotes 6/6 y stock 22', (select string_agg(lot_code||':'||qty_remaining, ',' order by lot_code) from public.product_lots), (select stock from public.products);
select public.create_sale(:'tok','20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":8}]','[{"method":"efectivo","amount":8000}]');
select 'EXPECT L1:0,L2:4 stock 14', (select string_agg(lot_code||':'||qty_remaining, ',' order by lot_code) from public.product_lots), (select stock from public.products);
-- mermas: motivo obligatorio
select 'EXPECT ERROR (sin motivo)'; select public.adjust_stock(:'tok','b0000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001',-1,'merma','');
select public.adjust_stock(:'tok','b0000000-0000-0000-0000-000000000002','30000000-0000-0000-0000-000000000001',-2,'merma','vencida');
select 'EXPECT stock 12', (select stock from public.products);
-- traspaso: origen -5, destino crea producto
select 'transfer', public.create_transfer(:'tok','c0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":5}]','reposición');
select 'EXPECT ERROR stock_insuficiente'; select public.create_transfer(:'tok','c0000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":99}]','');
select public.receive_transfer(:'tok','c0000000-0000-0000-0000-000000000001');
select public.receive_transfer(:'tok','c0000000-0000-0000-0000-000000000001'); -- idempotente
select 'EXPECT origen 7, destino 5', store_id::text like '%1' as origen, stock from public.products order by store_id;
select 'kardex', reason, delta, ref from public.stock_movements order by created_at;
-- compras
select public.save_supplier(:'tok','d0000000-0000-0000-0000-000000000001','Distribuidora','76.000.000-0','','',30,true);
select 'po', public.save_purchase(:'tok','e0000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','d0000000-0000-0000-0000-000000000001','[{"product_id":"30000000-0000-0000-0000-000000000001","qty":20,"unit_cost":600}]',null,'',true);
select id item_id from public.purchase_items \gset
select 'partial', public.receive_purchase(:'tok','f0000000-0000-0000-0000-000000000001','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":12,"lot":"L3","expires_on":"2027-01-01"}]',:'item_id')::jsonb);
select 'EXPECT ERROR recepcion_excede'; select public.receive_purchase(:'tok','f0000000-0000-0000-0000-000000000002','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":9}]',:'item_id')::jsonb);
select 'full', public.receive_purchase(:'tok','f0000000-0000-0000-0000-000000000003','e0000000-0000-0000-0000-000000000001',format('[{"item_id":"%s","qty":8}]',:'item_id')::jsonb);
select 'EXPECT recibida, stock 7+20=27, cost 600', (select status from public.purchase_orders), (select stock from public.products where store_id='10000000-0000-0000-0000-000000000001'), (select cost from public.products where store_id='10000000-0000-0000-0000-000000000001');
select 'payables', amount, due_on - current_date as dias from public.payables order by amount;
select public.pay_payable(:'tok','f0000000-0000-0000-0000-000000000001','transferencia');
select 'EXPECT paid 1', count(*) from public.payables where paid_at is not null;
select 'EXPECT ERROR direct update denied'; update public.stock_movements set delta = 999;
