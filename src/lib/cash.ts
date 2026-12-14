import type { CashMovement, FiadoMovement, Method, Sale, SalePayment, Shift } from './types'

/** Pagos de una venta; si no hay detalle (datos antiguos) se asume un único pago por el total. */
export function paymentsOf(sale: Sale, all: SalePayment[]): { method: Method; amount: number }[] {
  const p = all.filter(x => x.sale_id === sale.id)
  if (p.length) return p
  return sale.method === 'mixto' ? [] : [{ method: sale.method, amount: sale.total }]
}

export interface ShiftSummary {
  cashSales: number; cardSales: number; transferSales: number; fiadoSales: number
  salesCount: number; cashAbonos: number; ingresos: number; retiros: number; gastos: number
  expectedCash: number
}

/** Resumen de un turno de caja. Efectivo esperado = apertura + ventas en efectivo + abonos en efectivo + ingresos − retiros − gastos. */
export function summarizeShift(shift: Shift, sales: Sale[], fiado: FiadoMovement[], movs: CashMovement[], pays: SalePayment[] = []): ShiftSummary {
  const s = sales.filter(x => x.shift_id === shift.id && !x.voided)
  const sum = (m: string) => s.reduce((a, x) => a + paymentsOf(x, pays).filter(p => p.method === m).reduce((b, p) => b + p.amount, 0), 0)
  const cashAbonos = fiado.filter(f => f.shift_id === shift.id && f.type === 'abono' && f.method === 'efectivo').reduce((a, f) => a + f.amount, 0)
  const m = movs.filter(x => x.shift_id === shift.id)
  const tot = (t: string) => m.filter(x => x.type === t).reduce((a, x) => a + x.amount, 0)
  const cashSales = sum('efectivo')
  const ingresos = tot('ingreso'), retiros = tot('retiro'), gastos = tot('gasto')
  return {
    cashSales, cardSales: sum('tarjeta'), transferSales: sum('transferencia'), fiadoSales: sum('fiado'),
    salesCount: s.length, cashAbonos, ingresos, retiros, gastos,
    expectedCash: shift.opening_cash + cashSales + cashAbonos + ingresos - retiros - gastos,
  }
}
