import type { Lot, Payable, Product, Purchase, Supplier } from './types'

export interface Alert { id: string; tone: 'crit' | 'warn'; title: string; detail: string; to: 'productos' | 'compras' | 'traspasos' }

/** Días desde hoy hasta una fecha (negativo = ya pasó). */
export const daysUntil = (iso: string, now = new Date()) => {
  const d = new Date(iso.length === 10 ? iso + 'T00:00:00' : iso)
  const t = new Date(now); t.setHours(0, 0, 0, 0); d.setHours(0, 0, 0, 0)
  return Math.round((d.getTime() - t.getTime()) / 86400000)
}

/** Alertas de inventario y compras: vencimientos, órdenes por llegar y cuentas por pagar. */
export function inventoryAlerts(a: { storeId: string; lots: Lot[]; products: Product[]; purchases: Purchase[]; payables: Payable[]; suppliers: Supplier[]; now?: Date }): Alert[] {
  const out: Alert[] = []
  const name = (id: string) => a.products.find(p => p.id === id)?.name ?? 'Producto'
  const lots = a.lots.filter(l => l.store_id === a.storeId && l.qty_remaining > 0 && l.expires_on)
  const expired = lots.filter(l => daysUntil(l.expires_on!, a.now) < 0)
  const soon = lots.filter(l => { const d = daysUntil(l.expires_on!, a.now); return d >= 0 && d <= 14 })
  if (expired.length) out.push({ id: 'lot-exp', tone: 'crit', title: `${expired.length} producto${expired.length > 1 ? 's' : ''} vencido${expired.length > 1 ? 's' : ''}`, detail: expired.slice(0, 3).map(l => `${name(l.product_id)} (${l.qty_remaining})`).join(', '), to: 'productos' })
  if (soon.length) out.push({ id: 'lot-soon', tone: 'warn', title: `${soon.length} producto${soon.length > 1 ? 's' : ''} por vencer (14 días)`, detail: soon.slice(0, 3).map(l => `${name(l.product_id)} · ${daysUntil(l.expires_on!, a.now)} d`).join(', '), to: 'productos' })
  const arriving = a.purchases.filter(p => p.store_id === a.storeId && (p.status === 'enviada' || p.status === 'parcial') && p.expected_on && daysUntil(p.expected_on, a.now) <= 3)
  if (arriving.length) out.push({ id: 'po', tone: arriving.some(p => daysUntil(p.expected_on!, a.now) < 0) ? 'crit' : 'warn', title: `${arriving.length} pedido${arriving.length > 1 ? 's' : ''} por llegar`, detail: arriving.slice(0, 3).map(p => `Pedido #${p.folio} ${a.suppliers.find(s => s.id === p.supplier_id)?.name ?? ''}`).join(', '), to: 'compras' })
  const due = a.payables.filter(p => p.store_id === a.storeId && !p.paid_at && daysUntil(p.due_on, a.now) <= 7)
  if (due.length) out.push({ id: 'pay', tone: due.some(p => daysUntil(p.due_on, a.now) < 0) ? 'crit' : 'warn', title: `${due.length} pago${due.length > 1 ? 's' : ''} a proveedores por vencer`, detail: `Total $${due.reduce((s, p) => s + p.amount, 0).toLocaleString('es-CL')}`, to: 'compras' })
  return out
}

/** Reposición sugerida: lo que falta para cubrir ~14 días de venta (o el doble del mínimo si no hay historial). */
export function suggestReorder(products: Product[], soldLast30: Map<string, number>): { product: Product; qty: number }[] {
  const out: { product: Product; qty: number }[] = []
  for (const p of products) {
    if (!p.active || p.stock > p.min_stock) continue
    const daily = (soldLast30.get(p.id) ?? 0) / 30
    const target = Math.max(p.min_stock * 2, Math.ceil(daily * 14))
    const qty = Math.ceil(target - p.stock)
    if (qty > 0) out.push({ product: p, qty })
  }
  return out.sort((a, b) => a.product.stock - b.product.stock)
}
