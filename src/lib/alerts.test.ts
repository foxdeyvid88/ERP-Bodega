import { describe, expect, it } from 'vitest'
import { inventoryAlerts, suggestReorder } from './alerts'
import { buildKardex } from './kardex'
import type { Lot, Product, Sale, SaleItem, StockMovement } from './types'

const now = new Date('2026-12-14T12:00:00')

describe('alertas de inventario', () => {
  it('vencimientos', () => {
    const lots = [
      { id: 'a', store_id: 's', product_id: 'p', qty_remaining: 3, expires_on: '2026-12-10' },
      { id: 'b', store_id: 's', product_id: 'p', qty_remaining: 2, expires_on: '2026-12-20' },
      { id: 'c', store_id: 's', product_id: 'p', qty_remaining: 0, expires_on: '2026-12-01' },
    ] as Lot[]
    const r = inventoryAlerts({ storeId: 's', lots, products: [{ id: 'p', name: 'Leche' } as Product], purchases: [], payables: [], suppliers: [], now })
    expect(r.map(x => x.id)).toEqual(['lot-exp', 'lot-soon'])
  })
  it('reposición sugerida', () => {
    const p = { id: 'p', active: true, stock: 2, min_stock: 5 } as Product
    expect(suggestReorder([p], new Map([['p', 60]]))[0].qty).toBe(26) // 2 u/día * 14 = 28, menos 2 en stock
    expect(suggestReorder([{ ...p, stock: 9 }], new Map())).toEqual([])
  })
})

describe('kardex', () => {
  it('saldo corrido', () => {
    const movs = [{ id: 'm1', product_id: 'p', delta: 10, reason: 'ingreso', created_at: '2026-12-01T10:00:00Z', staff_name: 'R', note: '' }] as StockMovement[]
    const sales = [{ id: 's1', created_at: '2026-12-02T10:00:00Z', voided: false, staff_name: 'M' }] as Sale[]
    const items = [{ id: 'i1', sale_id: 's1', product_id: 'p', qty: 3 }] as SaleItem[]
    const k = buildKardex('p', 7, movs, sales, items)
    expect(k.map(r => [r.kind, r.delta, r.balance])).toEqual([['venta', -3, 7], ['ingreso', 10, 10]])
  })
})
