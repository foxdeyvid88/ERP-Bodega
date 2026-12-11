import type { Customer, Product, Sale, SaleItem, Shift } from './types'

export type Range = 'hoy' | '7d' | '30d'

export function rangeStart(range: Range, now = new Date()): Date {
  const d = new Date(now); d.setHours(0, 0, 0, 0)
  if (range === '7d') d.setDate(d.getDate() - 6)
  if (range === '30d') d.setDate(d.getDate() - 29)
  return d
}

export interface StoreStats { storeId: string; total: number; count: number; margin: number; ticket: number }

export function salesInRange(sales: Sale[], range: Range, storeIds: string[], now = new Date()) {
  const from = rangeStart(range, now).getTime()
  return sales.filter(s => !s.voided && storeIds.includes(s.store_id) && new Date(s.created_at).getTime() >= from)
}

export function statsByStore(sales: Sale[], items: SaleItem[], storeIds: string[]): StoreStats[] {
  const byId = new Map<string, SaleItem[]>()
  for (const i of items) { const a = byId.get(i.sale_id); a ? a.push(i) : byId.set(i.sale_id, [i]) }
  return storeIds.map(storeId => {
    const ss = sales.filter(s => s.store_id === storeId)
    const total = ss.reduce((a, s) => a + s.total, 0)
    const margin = ss.reduce((a, s) => a + (byId.get(s.id) ?? []).reduce((b, i) => b + (i.price - i.cost) * i.qty, 0), 0)
    return { storeId, total, count: ss.length, margin, ticket: ss.length ? Math.round(total / ss.length) : 0 }
  })
}

export function byMethod(sales: Sale[]) {
  const r = { efectivo: 0, tarjeta: 0, transferencia: 0, fiado: 0 }
  for (const s of sales) r[s.method] += s.total
  return r
}

export function byDay(sales: Sale[], days: number, now = new Date()) {
  const out: { label: string; total: number; key: string }[] = []
  for (let i = days - 1; i >= 0; i--) {
    const d = new Date(now); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i)
    out.push({ key: d.toDateString(), label: `${d.getDate()}/${d.getMonth() + 1}`, total: 0 })
  }
  for (const s of sales) { const k = new Date(s.created_at).toDateString(); const o = out.find(x => x.key === k); if (o) o.total += s.total }
  return out
}

export function byHour(sales: Sale[]) {
  const out = Array.from({ length: 24 }, (_, h) => ({ label: `${h}h`, total: 0, h }))
  for (const s of sales) out[new Date(s.created_at).getHours()].total += s.total
  return out.filter(o => o.h >= 7 && o.h <= 23)
}

export function topProducts(sales: Sale[], items: SaleItem[], limit = 5) {
  const ids = new Set(sales.map(s => s.id))
  const m = new Map<string, { name: string; qty: number; total: number }>()
  for (const i of items) {
    if (!ids.has(i.sale_id)) continue
    const k = i.name
    const o = m.get(k) ?? { name: i.name, qty: 0, total: 0 }
    o.qty += i.qty; o.total += i.price * i.qty; m.set(k, o)
  }
  return [...m.values()].sort((a, b) => b.total - a.total).slice(0, limit)
}

export const lowStock = (products: Product[], storeIds: string[]) =>
  products.filter(p => p.active && storeIds.includes(p.store_id) && p.stock <= p.min_stock).sort((a, b) => a.stock - b.stock)

export const fiadoByStore = (customers: Customer[], storeIds: string[]) =>
  storeIds.map(id => ({ storeId: id, debt: customers.filter(c => c.store_id === id && c.active).reduce((a, c) => a + c.debt, 0) }))

export const closedShiftsWithDiff = (shifts: Shift[], storeIds: string[]) =>
  shifts.filter(s => s.closed_at && storeIds.includes(s.store_id) && s.counted_cash != null && s.expected_cash != null)
    .sort((a, b) => (b.closed_at! > a.closed_at! ? 1 : -1))
