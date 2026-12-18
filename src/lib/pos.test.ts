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

import { stockProblem } from './pos'
describe('validación de stock al vender', () => {
  const pan = { name: 'Pan', stock: 1, unit: 'unid' }
  it('permite lo que alcanza', () => { expect(stockProblem(pan, 1)).toBeNull() })
  it('avisa cuánto queda', () => { expect(stockProblem(pan, 10)).toBe('Solo queda 1 unidad de Pan.') })
  it('sin stock', () => { expect(stockProblem({ ...pan, stock: 0 }, 1)).toBe('Pan no tiene stock.') })
  it('por kilo, en gramos', () => { expect(stockProblem({ name: 'Queso', stock: 0.25, unit: 'kg' }, 0.5)).toBe('Solo quedan 250 g de Queso.') })
  it('stock negativo cuenta como sin stock', () => { expect(stockProblem({ ...pan, stock: -3 }, 1)).toBe('Pan no tiene stock.') })
})
describe('mensaje cuando ya está todo en el carrito', () => {
  it('no repite «solo quedan»', () => { expect(stockProblem({ name: 'Pan', stock: 3, unit: 'unid' }, 4, 3)).toBe('Ya tienes en el carrito todo el stock de Pan (3).') })
})
