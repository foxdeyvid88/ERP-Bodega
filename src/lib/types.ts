export type Role = 'owner' | 'admin' | 'cashier'
export type Method = 'efectivo' | 'tarjeta' | 'transferencia' | 'fiado'
export type SaleMethod = Method | 'mixto'
export const METHOD_LABEL: Record<SaleMethod, string> = { efectivo: 'Efectivo', tarjeta: 'Tarjeta', transferencia: 'Transferencia', fiado: 'Fiado', mixto: 'Pago mixto' }
export const ROLE_LABEL: Record<Role, string> = { owner: 'Jefe', admin: 'Jefe', cashier: 'Vendedor' }
/** Descuento máximo (fracción del subtotal) que puede dar un vendedor sin autorización del jefe. */
export const SELLER_MAX_DISCOUNT = 0.1

export interface Company { id: string; name: string }
export interface Store { id: string; name: string; comuna: string; active: boolean; cupo_fiado_defecto?: number | null }
export interface Staff {
  id: string; store_id: string | null; name: string; role: Role
  pin_hash?: string; pin_salt?: string; pass_hash?: string; pass_salt?: string; active: boolean // PIN y contraseña solo existen en el demo; en la nube viven en el servidor
}
export interface Product {
  id: string; store_id: string; name: string; unit: string; barcode: string
  price: number; cost: number; stock: number; min_stock: number; icon: string; active: boolean; sku?: string
}
export interface Customer {
  id: string; store_id: string; name: string; phone: string; debt: number
  last_notice_at: string | null; active: boolean; credit_limit?: number | null
}
export interface Shift {
  id: string; store_id: string; staff_id: string | null; staff_name: string
  opening_cash: number; opened_at: string; closed_at: string | null
  expected_cash: number | null; counted_cash: number | null; note: string
}
export interface Sale {
  id: string; store_id: string; shift_id: string | null; staff_id: string | null; staff_name: string
  customer_id: string | null; method: SaleMethod; total: number; cash_received: number | null
  voided: boolean; created_at: string; subtotal?: number | null; discount?: number
}
export interface SalePayment { id: string; sale_id: string; method: Method; amount: number }
export interface SaleItem {
  id: string; sale_id: string; product_id: string | null; name: string
  qty: number; price: number; cost: number
}
export interface FiadoMovement {
  id: string; store_id: string; customer_id: string; sale_id: string | null; shift_id: string | null
  type: 'fiado' | 'abono'; method: string | null; amount: number; detail: string
  staff_name: string; created_at: string
}
export interface CashMovement {
  id: string; store_id: string; shift_id: string
  type: 'retiro' | 'gasto' | 'ingreso'; amount: number; note: string; staff_name: string; created_at: string
}
export type StockReason = 'ingreso' | 'ajuste' | 'merma' | 'compra' | 'traspaso_salida' | 'traspaso_entrada' | 'traspaso_anulado'
export interface StockMovement {
  id: string; store_id: string; product_id: string; delta: number
  reason: StockReason; note: string; staff_name: string; created_at: string; ref?: string | null
}
export const REASON_LABEL: Record<StockReason | 'venta' | 'anulacion', string> = {
  ingreso: 'Ingreso', ajuste: 'Ajuste', merma: 'Merma', compra: 'Compra', traspaso_salida: 'Traspaso (salida)', traspaso_entrada: 'Traspaso (entrada)',
  traspaso_anulado: 'Traspaso anulado', venta: 'Venta', anulacion: 'Venta anulada',
}
export interface Supplier { id: string; name: string; rut: string; phone: string; email: string; payment_days: number; active: boolean }
export interface Lot { id: string; store_id: string; product_id: string; lot_code: string; expires_on: string | null; qty_initial: number; qty_remaining: number; received_at: string }
export interface Transfer {
  id: string; folio: number; from_store: string; to_store: string; status: 'enviado' | 'recibido' | 'anulado'
  note: string; created_by: string; created_at: string; received_by: string | null; received_at: string | null
}
export interface TransferItem { id: string; transfer_id: string; product_id: string | null; name: string; sku: string | null; barcode?: string | null; unit: string; price: number; cost: number; qty: number }
export interface Purchase {
  id: string; store_id: string; supplier_id: string; folio: number; status: 'borrador' | 'enviada' | 'parcial' | 'recibida' | 'anulada'
  expected_on: string | null; note: string; created_by: string; created_at: string
}
export interface PurchaseItem { id: string; purchase_id: string; product_id: string; qty_ordered: number; qty_received: number; unit_cost: number }
export interface Payable { id: string; store_id: string; supplier_id: string; purchase_id: string | null; amount: number; due_on: string; paid_at: string | null; paid_method: string | null; created_at: string }

/** Línea del carrito: un producto del catálogo o un monto libre (sin producto). */
export interface CartLine { key: string; productId?: string; qty: number; free?: { name: string; price: number } }
export interface HeldSale { id: string; storeId: string; label: string; lines: CartLine[]; discount: Discount; at: string }
export type Discount = { kind: 'none' } | { kind: 'pct'; value: number } | { kind: 'amt'; value: number }

export const PLAN_PRICE_PER_STORE = 19990
