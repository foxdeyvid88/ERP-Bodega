export type Role = 'owner' | 'admin' | 'cashier'
export type Method = 'efectivo' | 'tarjeta' | 'transferencia' | 'fiado'

export interface Company { id: string; name: string }
export interface Store { id: string; name: string; comuna: string; active: boolean }
export interface Staff {
  id: string; store_id: string | null; name: string; role: Role
  pin_hash?: string; pin_salt?: string; active: boolean // el PIN solo existe en el demo; en la nube vive en el servidor
}
export interface Product {
  id: string; store_id: string; name: string; unit: string; barcode: string
  price: number; cost: number; stock: number; min_stock: number; icon: string; active: boolean
}
export interface Customer {
  id: string; store_id: string; name: string; phone: string; debt: number
  last_notice_at: string | null; active: boolean
}
export interface Shift {
  id: string; store_id: string; staff_id: string | null; staff_name: string
  opening_cash: number; opened_at: string; closed_at: string | null
  expected_cash: number | null; counted_cash: number | null; note: string
}
export interface Sale {
  id: string; store_id: string; shift_id: string | null; staff_id: string | null; staff_name: string
  customer_id: string | null; method: Method; total: number; cash_received: number | null
  voided: boolean; created_at: string
}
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
export interface StockMovement {
  id: string; store_id: string; product_id: string; delta: number
  reason: 'ingreso' | 'ajuste'; note: string; staff_name: string; created_at: string
}

export interface CartLine { productId: string; qty: number }

export const PLAN_PRICE_PER_STORE = 19990
