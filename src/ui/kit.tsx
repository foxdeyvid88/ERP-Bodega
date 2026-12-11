import { useEffect, useState, type ReactNode } from 'react'

/* ───────── Toast ───────── */
type T = { id: number; msg: string; tone: 'green' | 'coral' }
let toasts: T[] = []
const subs = new Set<() => void>()
export function toast(msg: string, tone: 'green' | 'coral' = 'green') {
  const t = { id: Date.now() + Math.random(), msg, tone }
  toasts = [...toasts, t]; subs.forEach(f => f())
  setTimeout(() => { toasts = toasts.filter(x => x.id !== t.id); subs.forEach(f => f()) }, 2600)
}
export function Toaster() {
  const [, tick] = useState(0)
  useEffect(() => { const f = () => tick(n => n + 1); subs.add(f); return () => { subs.delete(f) } }, [])
  return (
    <div className="pointer-events-none fixed left-0 right-0 top-3 z-[90] flex flex-col items-center gap-2 px-4" role="status" aria-live="polite">
      {toasts.map(t => (
        <div key={t.id} className={`bg-bodega-ink text-white border-l-4 ${t.tone === 'coral' ? 'border-bodega-coral' : 'border-bodega-green'} px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold max-w-[360px]`}>{t.msg}</div>
      ))}
    </div>
  )
}

/* ───────── Hoja inferior (móvil) / modal (escritorio) ───────── */
export function Sheet({ open, onClose, children }: { open: boolean; onClose: () => void; children: ReactNode }) {
  useEffect(() => {
    if (!open) return
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 bg-bodega-ink/45 backdrop-blur-[1px] flex flex-col justify-end md:justify-center md:items-center md:p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-t-[28px] md:rounded-[24px] p-5 shadow-2xl animate-slide-up md:animate-none max-h-[88dvh] md:max-w-lg w-full overflow-y-auto no-scrollbar safe-b" role="dialog" aria-modal="true">
        <div className="w-10 h-1.5 bg-[#E0DCD5] rounded-full mx-auto mb-3.5 md:hidden" />
        {children}
      </div>
    </div>
  )
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (<div><label className="lbl">{label}</label>{children}</div>)

export function PinPad({ value, onChange, max = 4 }: { value: string; onChange: (v: string) => void; max?: number }) {
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1))
    if (k === 'C') return onChange('')
    if (value.length < max) onChange(value + k)
  }
  return (
    <div className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map(k => (
        <button key={k} type="button" onClick={() => press(k)} className="pressable h-14 rounded-2xl bg-white border border-bodega-border font-extrabold text-[20px] flex items-center justify-center">
          {k === 'del' ? <Icon name="backspace" /> : k}
        </button>
      ))}
    </div>
  )
}

/* ───────── Íconos de línea ───────── */
const P: Record<string, ReactNode> = {
  vender: <><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z" /><path d="M3 6h18" /><path d="M16 10a4 4 0 0 1-8 0" /></>,
  productos: <><path d="m7.5 4.27 9 5.15" /><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z" /><path d="m3.3 7 8.7 5 8.7-5" /><path d="M12 22V12" /></>,
  fiado: <><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" /><circle cx="9" cy="7" r="4" /><path d="M22 21v-2a4 4 0 0 0-3-3.87" /><path d="M16 3.13a4 4 0 0 1 0 7.75" /></>,
  caja: <><rect width="20" height="14" x="2" y="5" rx="2" /><line x1="2" x2="22" y1="10" y2="10" /></>,
  panel: <><path d="M3 3v18h18" /><path d="M7 15l4-4 3 3 5-6" /></>,
  plan: <><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /><polyline points="9 22 9 12 15 12 15 22" /></>,
  search: <><circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" /></>,
  camera: <><path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z" /><circle cx="12" cy="13" r="3" /></>,
  cloud: <><path d="M12 13v8" /><path d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242" /><path d="m9 15 2 2 4-4" /></>,
  cloudOff: <><path d="m2 2 20 20" /><path d="M5.782 5.782A7 7 0 0 0 9 19h8.5a4.5 4.5 0 0 0 1.307-.193" /><path d="M21.532 16.5A4.5 4.5 0 0 0 17.5 10h-1.79A7.008 7.008 0 0 0 10 5.07" /></>,
  chevron: <path d="m6 9 6 6 6-6" />,
  back: <><path d="m12 19-7-7 7-7" /><path d="M19 12H5" /></>,
  cash: <><rect width="20" height="12" x="2" y="6" rx="2" /><circle cx="12" cy="12" r="2" /><path d="M6 12h.01M18 12h.01" /></>,
  card: <><rect width="20" height="14" x="2" y="5" rx="2" /><line x1="2" x2="22" y1="10" y2="10" /></>,
  transfer: <><path d="m17 2 4 4-4 4" /><path d="M3 11v-1a4 4 0 0 1 4-4h14" /><path d="m7 22-4-4 4-4" /><path d="M21 13v1a4 4 0 0 1-4 4H3" /></>,
  whatsapp: <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />,
  backspace: <><path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z" /><line x1="18" y1="9" x2="12" y2="15" /><line x1="12" y1="9" x2="18" y2="15" /></>,
  trash: <><path d="M3 6h18" /><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" /><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" /></>,
  edit: <path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z" />,
  plus: <><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></>,
  boxplus: <><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z" /><line x1="12" y1="8" x2="12" y2="16" /><line x1="8" y1="12" x2="16" y2="12" /></>,
  history: <><path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M12 7v5l4 2" /></>,
  user: <><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></>,
  more: <><circle cx="5" cy="12" r="1.5" /><circle cx="12" cy="12" r="1.5" /><circle cx="19" cy="12" r="1.5" /></>,
  logout: <><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" /><polyline points="16 17 21 12 16 7" /><line x1="21" y1="12" x2="9" y2="12" /></>,
  check: <polyline points="20 6 9 17 4 12" />,
  receipt: <><path d="M4 2v20l3-2 3 2 3-2 3 2 3-2V2l-3 2-3-2-3 2-3-2-3 2Z" /><path d="M8 8h8M8 12h8M8 16h5" /></>,
  swap: <><path d="m16 3 4 4-4 4" /><path d="M20 7H4" /><path d="m8 21-4-4 4-4" /><path d="M4 17h16" /></>,
}
export function Icon({ name, className = 'w-5 h-5', stroke = 2 }: { name: string; className?: string; stroke?: number }) {
  return <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeLinejoin="round" aria-hidden>{P[name]}</svg>
}

/* ───────── Ilustraciones de producto (SVG, sin fotos) ───────── */
const ART: Record<string, ReactNode> = {
  pan: <><ellipse cx="32" cy="46" rx="22" ry="6" fill="#F2E6D8" /><path d="M12 37C12 25.5 20.5 18 32 18C43.5 18 52 25.5 52 37C52 42.5 46.5 45 32 45C17.5 45 12 42.5 12 37Z" fill="#E9B872" stroke="#B67A34" strokeWidth="2.2" /><path d="M22 25C24 27 25.5 29.5 26 32M32 23C33 25.5 34 28.5 34 31.5M42 25C41 27.5 40 29.5 39.5 32" stroke="#B67A34" strokeWidth="2.2" strokeLinecap="round" /></>,
  leche: <><rect x="20" y="22" width="24" height="30" rx="4" fill="#fff" stroke="#3B82A6" strokeWidth="2.2" /><path d="M20 22L25 14H39L44 22H20Z" fill="#DCEFF8" stroke="#3B82A6" strokeWidth="2.2" strokeLinejoin="round" /><rect x="25" y="10" width="14" height="4" rx="1.5" fill="#3B82A6" /><rect x="20" y="31" width="24" height="11" fill="#E8F7F2" /><circle cx="32" cy="36.5" r="3.5" fill="#0F9D76" /></>,
  huevos: <><rect x="11" y="34" width="42" height="14" rx="5" fill="#E8DCCB" stroke="#9F876D" strokeWidth="2.2" /><ellipse cx="22" cy="31" rx="6.5" ry="9" fill="#F9E5C9" stroke="#B48A5A" strokeWidth="2.2" /><ellipse cx="32" cy="29" rx="6.5" ry="9.5" fill="#FBEBD6" stroke="#B48A5A" strokeWidth="2.2" /><ellipse cx="42" cy="31" rx="6.5" ry="9" fill="#F6DFC0" stroke="#B48A5A" strokeWidth="2.2" /></>,
  bebida: <><rect x="27" y="10" width="10" height="5" rx="2" fill="#FF7A59" /><path d="M27 15H37L41 24V48C41 50.8 38.8 53 36 53H28C25.2 53 23 50.8 23 48V24L27 15Z" fill="#5A3327" stroke="#3B1E16" strokeWidth="2.2" strokeLinejoin="round" /><rect x="23" y="29" width="18" height="11" fill="#FF7A59" /><path d="M27 34.5H37" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" /></>,
  arroz: <><rect x="17" y="16" width="30" height="36" rx="7" fill="#F7F4EE" stroke="#8C8375" strokeWidth="2.2" /><path d="M21 16L24 11H40L43 16" fill="#E8F7F2" stroke="#0F9D76" strokeWidth="2.2" strokeLinejoin="round" /><circle cx="32" cy="34" r="7.5" fill="#E8F7F2" stroke="#0F9D76" strokeWidth="2" /></>,
  aceite: <><rect x="27" y="10" width="10" height="5" rx="2" fill="#0F9D76" /><path d="M28 15H36L40 25V48C40 50.8 37.8 53 35 53H29C26.2 53 24 50.8 24 48V25L28 15Z" fill="#F7D560" stroke="#B58917" strokeWidth="2.2" strokeLinejoin="round" /><rect x="24" y="30" width="16" height="11" fill="#fff" /><circle cx="32" cy="35.5" r="3.2" fill="#F5B82E" /></>,
  cafe: <><rect x="18" y="18" width="28" height="34" rx="6" fill="#7A4B31" stroke="#4D2C1A" strokeWidth="2.2" /><rect x="16" y="12" width="32" height="7" rx="3" fill="#4D2C1A" /><rect x="18" y="29" width="28" height="12" fill="#F3E5D8" /><circle cx="32" cy="35" r="3.5" fill="#7A4B31" /></>,
  generico: <><rect x="16" y="18" width="32" height="32" rx="8" fill="#E8F7F2" stroke="#0F9D76" strokeWidth="2.2" /><path d="M24 34L30 40L41 27" stroke="#0F9D76" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" fill="none" /></>,
}
export const ProductArt = ({ icon, className = 'w-12 h-12' }: { icon: string; className?: string }) => (
  <svg viewBox="0 0 64 64" className={className} fill="none" aria-hidden>{ART[icon] ?? ART.generico}</svg>
)
