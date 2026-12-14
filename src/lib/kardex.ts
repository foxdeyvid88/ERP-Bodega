import type { Sale, SaleItem, StockMovement } from './types'

export interface KardexRow {
  id: string; at: string; product_id: string; kind: string; delta: number; note: string; who: string; ref: string | null; balance: number
}

/** Kardex de un producto: movimientos de inventario + ventas (y anulaciones), del más nuevo al más antiguo, con el saldo después de cada uno. */
export function buildKardex(productId: string, currentStock: number, movs: StockMovement[], sales: Sale[], items: SaleItem[]): KardexRow[] {
  const rows: Omit<KardexRow, 'balance'>[] = []
  for (const m of movs) if (m.product_id === productId) rows.push({ id: m.id, at: m.created_at, product_id: productId, kind: m.reason, delta: m.delta, note: m.note, who: m.staff_name, ref: m.ref ?? null })
  for (const i of items) {
    if (i.product_id !== productId) continue
    const s = sales.find(x => x.id === i.sale_id)
    if (!s) continue
    rows.push({ id: `v-${i.id}`, at: s.created_at, product_id: productId, kind: 'venta', delta: -i.qty, note: '', who: s.staff_name, ref: null })
    if (s.voided) rows.push({ id: `a-${i.id}`, at: s.created_at, product_id: productId, kind: 'anulacion', delta: i.qty, note: 'Venta anulada', who: s.staff_name, ref: null })
  }
  rows.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0))
  let bal = currentStock
  return rows.map(r => { const out = { ...r, balance: bal }; bal -= r.delta; return out })
}
