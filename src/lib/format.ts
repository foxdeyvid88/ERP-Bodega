export const clp = (n: number) => {
  const v = Math.round(Number(n) || 0)
  return (v < 0 ? '-$' : '$') + Math.abs(v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.')
}
export const uid = (): string =>
  (globalThis.crypto && 'randomUUID' in globalThis.crypto)
    ? globalThis.crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16)
      })
export const nowIso = () => new Date().toISOString()
export const folio = (id: string) => id.slice(0, 6).toUpperCase()
export const qtyLabel = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(2).replace(/\.?0+$/, '').replace('.', ','))

export function relTime(iso: string, now = Date.now()): string {
  const d = new Date(iso)
  const diff = now - d.getTime()
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const sameDay = new Date(now).toDateString() === d.toDateString()
  if (sameDay) return `Hoy, ${hh}:${mm}`
  const days = Math.floor(diff / 86400000)
  if (days <= 1) return `Ayer, ${hh}:${mm}`
  return `${d.getDate()}/${d.getMonth() + 1}, ${hh}:${mm}`
}
export const startOfDay = (d = new Date()) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x }

/** Cantidad con su unidad: los productos por kilo se muestran en gramos cuando es menos de 1 kg. */
export const qtyUnit = (n: number, unit: string) => (unit === 'kg' ? (n < 1 ? `${Math.round(n * 1000)} g` : `${qtyLabel(n)} kg`) : qtyLabel(n))
