import { describe, expect, it } from 'vitest'
import { summarizeShift } from './cash'
import type { Sale, Shift } from './types'

const shift = { id: 's1', opening_cash: 20000 } as Shift
const sale = (o: Partial<Sale>) => ({ shift_id: 's1', voided: false, method: 'efectivo', total: 1000, ...o }) as Sale

describe('summarizeShift', () => {
  it('calcula el efectivo esperado', () => {
    const r = summarizeShift(
      shift,
      [sale({ total: 5000 }), sale({ method: 'tarjeta', total: 9000 }), sale({ total: 700, voided: true }), sale({ method: 'fiado', total: 3000 })],
      [{ shift_id: 's1', type: 'abono', method: 'efectivo', amount: 2000 } as any, { shift_id: 's1', type: 'abono', method: 'transferencia', amount: 4000 } as any],
      [{ shift_id: 's1', type: 'retiro', amount: 10000 } as any, { shift_id: 's1', type: 'gasto', amount: 1500 } as any],
    )
    expect(r.cashSales).toBe(5000)
    expect(r.cashAbonos).toBe(2000)
    expect(r.expectedCash).toBe(20000 + 5000 + 2000 - 10000 - 1500)
    expect(r.salesCount).toBe(3)
  })
})

describe('pago mixto', () => {
  it('suma solo la parte en efectivo del pago mixto', () => {
    const s = { id: 'm1', shift_id: 's1', voided: false, method: 'mixto', total: 6000 } as Sale
    const r = summarizeShift(shift, [s], [], [], [
      { id: '1', sale_id: 'm1', method: 'efectivo', amount: 2000 }, { id: '2', sale_id: 'm1', method: 'tarjeta', amount: 3000 }, { id: '3', sale_id: 'm1', method: 'fiado', amount: 1000 },
    ])
    expect(r.cashSales).toBe(2000); expect(r.cardSales).toBe(3000); expect(r.fiadoSales).toBe(1000)
    expect(r.expectedCash).toBe(22000)
  })
})
