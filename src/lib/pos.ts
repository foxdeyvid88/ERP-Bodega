import { qtyUnit } from './format'
import type { CartLine, Discount, Method, Product, Role } from './types'
import { SELLER_MAX_DISCOUNT } from './types'

export interface Priced { line: CartLine; name: string; price: number; cost: number; sku?: string; unit?: string }

/** Une las líneas del carrito con el catálogo. Los montos libres llevan su propio precio. */
export function priceLines(lines: CartLine[], products: Product[]): Priced[] {
  const out: Priced[] = []
  for (const line of lines) {
    if (line.free) { out.push({ line, name: line.free.name, price: line.free.price, cost: 0 }); continue }
    const p = products.find(x => x.id === line.productId)
    if (p) out.push({ line, name: p.name, price: p.price, cost: p.cost, sku: p.sku, unit: p.unit })
  }
  return out
}

export const subtotalOf = (priced: Priced[]) => priced.reduce((a, x) => a + Math.round(x.price * x.line.qty), 0)

export function discountAmount(sub: number, d: Discount): number {
  if (d.kind === 'pct') return Math.min(sub, Math.floor(sub * Math.max(0, d.value) / 100))
  if (d.kind === 'amt') return Math.min(sub, Math.max(0, Math.round(d.value)))
  return 0
}
/** Tope de descuento en pesos para un rol: el jefe no tiene tope (pero nunca el total), el vendedor hasta 10%. */
export function maxDiscount(role: Role, sub: number): number {
  return role === 'cashier' ? Math.floor(sub * SELLER_MAX_DISCOUNT) : Math.max(0, sub - 1)
}

export interface Pay { method: Method; amount: number }
/** Revisa un pago mixto: la suma debe ser igual al total y no repetir medios. Devuelve el mensaje de error o null. */
export function checkPayments(pays: Pay[], total: number, cashReceived: number | null, hasCustomer: boolean): string | null {
  if (!pays.length) return 'Agrega al menos un medio de pago.'
  if (new Set(pays.map(p => p.method)).size !== pays.length) return 'Un medio de pago no puede repetirse.'
  if (pays.some(p => !(p.amount > 0))) return 'Cada pago debe ser mayor a 0.'
  const paid = pays.reduce((a, p) => a + p.amount, 0)
  if (paid !== total) return paid < total ? `Faltan ${total - paid} por asignar.` : `Los pagos superan el total en ${paid - total}.`
  const cash = pays.find(p => p.method === 'efectivo')
  if (cash && cashReceived != null && cashReceived < cash.amount) return 'El efectivo recibido no alcanza.'
  if (pays.some(p => p.method === 'fiado') && !hasCustomer) return 'Elige un cliente para el fiado.'
  return null
}

/** Mensaje si se quiere vender más de lo que hay en stock; null si alcanza. */
export function stockProblem(p: { name: string; stock: number; unit: string }, wanted: number, inCart = 0): string | null {
  if (wanted <= p.stock + 1e-9) return null
  if (p.stock <= 0) return `${p.name} no tiene stock.`
  if (inCart >= p.stock - 1e-9) return `Ya tienes en el carrito todo el stock de ${p.name} (${qtyUnit(p.stock, p.unit)}).`
  const unit = p.unit === 'kg' ? '' : p.stock === 1 ? ' unidad' : ' unidades'
  return `Solo ${p.stock === 1 && p.unit !== 'kg' ? 'queda' : 'quedan'} ${qtyUnit(p.stock, p.unit)}${unit} de ${p.name}.`
}
