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

import { productPerformance, stagnant, toCsv } from './analytics'
import type { Product } from './types'
describe('rentabilidad', () => {
  const prods = [{ id: 'p1', name: 'Pan', active: true, stock: 4 }, { id: 'p2', name: 'Sal', active: true, stock: 9 }] as Product[]
  const its = [{ sale_id: 'a', product_id: 'p1', name: 'Pan', qty: 2, price: 1500, cost: 1000 }] as SaleItem[]
  it('margen, rotación y estancados', () => {
    const perf = productPerformance(sales.slice(0, 1), its, prods)
    expect(perf[0]).toMatchObject({ qty: 2, revenue: 3000, profit: 1000, marginPct: 33, rotation: 0.5 })
    expect(stagnant(perf).map(p => p.name)).toEqual(['Sal'])
  })
  it('csv para Excel', () => { expect(toCsv([['a;b', 'c"d'], [1, 2]])).toBe('﻿"a;b";"c""d"\r\n1;2') })
})

import { pctChange, previousSales } from './analytics'
describe('comparación con el período anterior', () => {
  const now = new Date('2026-12-18T15:00:00')
  const at = (iso: string, id: string, total: number, voided = false) => ({ id, store_id: 'x', total, voided, created_at: new Date(iso).toISOString() }) as Sale
  const ss = [at('2026-12-17T10:00:00', 'ayer', 5000), at('2026-12-18T10:00:00', 'hoy', 9000), at('2026-12-16T10:00:00', 'antes', 1000), at('2026-12-17T11:00:00', 'nula', 7000, true)]
  it('hoy se compara con ayer', () => {
    expect(previousSales(ss, 'hoy', ['x'], now).map(s => s.id)).toEqual(['ayer'])
  })
  it('7 días se compara con los 7 anteriores', () => {
    expect(previousSales(ss, '7d', ['x'], now)).toHaveLength(0)
  })
  it('porcentaje', () => {
    expect(pctChange(9000, 5000)).toBe(80)
    expect(pctChange(100, 0)).toBeNull()
  })
})
