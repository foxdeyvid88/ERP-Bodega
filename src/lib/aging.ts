import type { FiadoMovement } from './types'

export interface Aging { b0: number; b31: number; b61: number; oldestDays: number }

/** Antigüedad de la deuda de un cliente: los abonos se aplican a las deudas más antiguas (FIFO) y lo que queda se clasifica por días. */
export function debtAging(movs: FiadoMovement[], now = Date.now()): Aging {
  const sorted = [...movs].sort((a, b) => (a.created_at < b.created_at ? -1 : 1))
  let credit = sorted.filter(m => m.type === 'abono').reduce((a, m) => a + m.amount, 0)
  const out: Aging = { b0: 0, b31: 0, b61: 0, oldestDays: 0 }
  for (const m of sorted) {
    if (m.type !== 'fiado') continue
    const used = Math.min(credit, m.amount); credit -= used
    const left = m.amount - used
    if (left <= 0) continue
    const days = Math.floor((now - new Date(m.created_at).getTime()) / 86400000)
    if (days > 60) out.b61 += left; else if (days > 30) out.b31 += left; else out.b0 += left
    out.oldestDays = Math.max(out.oldestDays, days)
  }
  return out
}
