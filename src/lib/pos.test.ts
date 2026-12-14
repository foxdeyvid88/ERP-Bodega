import { describe, expect, it } from 'vitest'
import { checkPayments, discountAmount, maxDiscount, priceLines, subtotalOf } from './pos'
import type { Product } from './types'

const prod = { id: 'p1', name: 'Pan', price: 2000, cost: 1000 } as Product

describe('pos', () => {
  it('subtotal con monto libre', () => {
    const lines = priceLines([{ key: 'a', productId: 'p1', qty: 2 }, { key: 'b', qty: 1, free: { name: 'Varios', price: 1000 } }], [prod])
    expect(subtotalOf(lines)).toBe(5000)
  })
  it('descuento por porcentaje y tope del vendedor', () => {
    expect(discountAmount(5000, { kind: 'pct', value: 10 })).toBe(500)
    expect(discountAmount(5000, { kind: 'amt', value: 99999 })).toBe(5000)
    expect(maxDiscount('cashier', 5000)).toBe(500)
    expect(maxDiscount('admin', 5000)).toBe(4999)
  })
  it('valida pago mixto', () => {
    expect(checkPayments([{ method: 'efectivo', amount: 2000 }, { method: 'tarjeta', amount: 2500 }], 4500, 5000, false)).toBeNull()
    expect(checkPayments([{ method: 'efectivo', amount: 2000 }], 4500, null, false)).toMatch(/Faltan/)
    expect(checkPayments([{ method: 'fiado', amount: 4500 }], 4500, null, false)).toMatch(/cliente/)
    expect(checkPayments([{ method: 'efectivo', amount: 4500 }], 4500, 4000, false)).toMatch(/alcanza/)
  })
})
