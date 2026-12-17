-- SYNTECH Bodega · reinicio de la base ANTES de instalar el esquema en español.
-- ⚠ BORRA todos los datos del negocio (empresas, bodegas, productos, ventas, equipo…).
-- No toca los usuarios de Authentication ni la tabla solicitudes_cuenta.
-- Úsalo UNA vez en el SQL Editor y después pega supabase/setup_all.sql.
do $$
declare r record;
begin
  -- tablas (nombres antiguos en inglés y nuevos en español)
  for r in select tablename from pg_tables where schemaname = 'public' and tablename = any (array[
    'companies','stores','staff','profiles','products','customers','shifts','sales','sale_items','sale_payments','fiado_movements','cash_movements',
    'suppliers','product_lots','transfers','transfer_items','purchase_orders','purchase_items','payables','stock_movements',
    'empresas','bodegas','equipo','perfiles','productos','clientes','turnos_caja','ventas','ventas_detalle','ventas_pagos','movimientos_fiado','movimientos_caja',
    'proveedores','lotes_producto','traspasos','traspasos_detalle','ordenes_compra','ordenes_compra_detalle','cuentas_por_pagar','movimientos_stock'])
  loop execute format('drop table if exists public.%I cascade', r.tablename); end loop;
  -- funciones públicas del esquema anterior y del nuevo
  for r in select p.oid::regprocedure as f from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.proname = any (array[
    'add_abono','add_cash_movement','add_fiado','add_store','adjust_stock','cancel_purchase','cancel_transfer','close_shift','create_company','create_sale','create_transfer',
    'deactivate_staff','mark_notice','my_company_id','open_shift','pay_payable','receive_purchase','receive_transfer','restock','save_customer','save_product','save_purchase',
    'save_staff','save_supplier','send_purchase','staff_login','staff_login_pin','staff_logout','void_sale','tg_fiado_debt','tg_sale_item_stock','tg_sale_void','tg_stock_movement',
    'registrar_abono','registrar_movimiento_caja','registrar_fiado','agregar_bodega','ajustar_stock','anular_orden_compra','anular_traspaso','cerrar_turno','crear_empresa','crear_venta',
    'crear_traspaso','desactivar_integrante','marcar_aviso','mi_empresa_id','abrir_turno','pagar_cuenta','recibir_compra','recibir_traspaso','ingresar_stock','guardar_cliente',
    'guardar_producto','guardar_compra','guardar_integrante','guardar_proveedor','enviar_compra','ingresar_con_clave','ingresar_con_pin','cerrar_sesion_equipo','anular_venta',
    'disparador_deuda_fiado','disparador_stock_venta','disparador_anular_venta','disparador_movimiento_stock','guardar_config_bodega','solicitar_contacto'])
  loop execute format('drop function if exists %s cascade', r.f); end loop;
end $$;
drop schema if exists private cascade;
