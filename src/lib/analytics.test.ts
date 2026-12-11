import { describe, expect, it } from 'vitest'
import { byMethod, statsByStore, topProducts } from './analytics'
import type { Sale, SaleItem } from './types'

const sales = [
  { id: 'a', store_id: 'x', total: 3000, method: 'efectivo', voided: false, created_at: new Date().toISOString() },
  { id: 'b', store_id: 'x', total: 1000, method: 'fiado', voided: false, created_at: new Date().toISOString() },
] as Sale[]
const items = [
  { sale_id: 'a', name: 'Pan', qty: 2, price: 1500, cost: 1000 },
  { sale_id: 'b', name: 'Leche', qty: 1, price: 1000, cost: 700 },
] as SaleItem[]

describe('analytics', () => {
  it('margen y ticket por bodega', () => {
    const [s] = statsByStore(sales, items, ['x'])
    expect(s.total).toBe(4000)
    expect(s.margin).toBe(1000 + 300)
    expect(s.ticket).toBe(2000)
  })
  it('por método y top', () => {
    expect(byMethod(sales).fiado).toBe(1000)
    expect(topProducts(sales, items)[0].name).toBe('Pan')
  })
})
