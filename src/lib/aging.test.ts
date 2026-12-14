import { describe, expect, it } from 'vitest'
import { debtAging } from './aging'
import type { FiadoMovement } from './types'

const day = 86400000
const mv = (type: 'fiado' | 'abono', amount: number, daysAgo: number, now: number) => ({ type, amount, created_at: new Date(now - daysAgo * day).toISOString() }) as FiadoMovement

describe('debtAging', () => {
  it('aplica abonos a la deuda más antigua', () => {
    const now = Date.now()
    const a = debtAging([mv('fiado', 10000, 70, now), mv('fiado', 5000, 40, now), mv('fiado', 3000, 5, now), mv('abono', 12000, 1, now)], now)
    expect(a.b61).toBe(0)
    expect(a.b31).toBe(3000) // 10000 saldado y 2000 del de 40 días
    expect(a.b0).toBe(3000)
    expect(a.oldestDays).toBe(40)
  })
})
