import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, ChevronUp, Banknote, BookUser, ChartLine, Check, ChevronDown, CloudCheck, CloudOff, Coffee, CreditCard, Croissant,
  CupSoda, Delete, Droplet, Egg, Ellipsis, History, Lock, LogOut, MessageCircle, Milk, Package, PackagePlus, Pencil, Plus, Receipt,
  Repeat, ScanBarcode, Search, ShoppingCart, Store, Trash2, TriangleAlert, User, Wallet, Wheat, X, type LucideIcon,
  LayoutDashboard, Truck, ClipboardList, Users, Pause, Tag, Download, Percent, Boxes, Building2, FileText, Keyboard, Clock, Play, ShieldCheck, Calculator, TrendingUp, Settings, MoreVertical,
} from 'lucide-react'

/* ───────── Toast ───────── */
type T = { id: number; msg: string; tone: 'green' | 'coral' | 'warn' }
let toasts: T[] = []
const subs = new Set<() => void>()
export function toast(msg: string, tone: 'green' | 'coral' | 'warn' = 'green') {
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
        <div key={t.id} className={`bg-midnight text-white border-l-4 ${t.tone === 'coral' ? 'border-crit' : t.tone === 'warn' ? 'border-warn' : 'border-electric'} px-4 py-3 rounded-2xl shadow-xl text-sm font-semibold max-w-[360px]`}>{t.msg}</div>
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
    <div className="fixed inset-0 z-50 bg-midnight/45 backdrop-blur-[1px] flex flex-col justify-end md:justify-center md:items-center md:p-4" onClick={e => e.target === e.currentTarget && onClose()}>
      <div className="bg-white rounded-t-[28px] md:rounded-[24px] p-5 shadow-2xl animate-slide-up md:animate-none max-h-[88dvh] md:max-w-lg w-full overflow-y-auto no-scrollbar safe-b" role="dialog" aria-modal="true">
        <div className="w-10 h-1.5 bg-[#CBD5E1] rounded-full mx-auto mb-3.5 md:hidden" />
        {children}
      </div>
    </div>
  )
}

export const Field = ({ label, children }: { label: string; children: ReactNode }) => (<div><label className="lbl">{label}</label>{children}</div>)

const numpadStack: number[] = []
let numpadSeq = 0
/**
 * Teclado numérico del PC: dígitos (también del numpad), Backspace = borrar y Delete/Escape = limpiar.
 * No se mete si el foco está en un campo de texto. Si hay varios teclados en pantalla (p. ej. el PIN sobre el cobro), manda el último abierto.
 */
export function useNumpad(onKey: (k: string) => void, enabled = true) {
  const ref = useRef(onKey); ref.current = onKey
  useEffect(() => {
    if (!enabled) return
    const id = ++numpadSeq; numpadStack.push(id)
    const h = (e: KeyboardEvent) => {
      if (numpadStack[numpadStack.length - 1] !== id || e.ctrlKey || e.metaKey || e.altKey) return
      const t = e.target as HTMLElement | null
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return
      if (/^[0-9]$/.test(e.key)) ref.current(e.key)
      else if (e.key === 'Backspace') ref.current('del')
      else if (e.key === 'Delete' || e.key === 'Escape') ref.current('C')
      else return
      e.preventDefault()
    }
    window.addEventListener('keydown', h)
    return () => { window.removeEventListener('keydown', h); const i = numpadStack.indexOf(id); if (i >= 0) numpadStack.splice(i, 1) }
  }, [enabled])
}

export function PinPad({ value, onChange, max = 4 }: { value: string; onChange: (v: string) => void; max?: number }) {
  const press = (k: string) => {
    if (k === 'del') return onChange(value.slice(0, -1))
    if (k === 'C') return onChange('')
    if (value.length < max) onChange(value + k)
  }
  useNumpad(press)
  return (
    <div className="grid grid-cols-3 gap-2">
      {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map(k => (
        <button key={k} type="button" onClick={() => press(k)} className="pressable h-14 rounded-2xl bg-white border border-line font-extrabold text-[20px] flex items-center justify-center">
          {k === 'del' ? <Icon name="backspace" /> : k}
        </button>
      ))}
    </div>
  )
}

/* ───────── Íconos (Lucide, trazo de línea) ───────── */
const MAP: Record<string, LucideIcon> = {
  vender: ShoppingCart, productos: Package, fiado: BookUser, caja: Wallet, panel: ChartLine, plan: Store,
  search: Search, camera: ScanBarcode, cloud: CloudCheck, cloudOff: CloudOff, chevron: ChevronDown, back: ArrowLeft,
  cash: Banknote, card: CreditCard, transfer: ArrowLeftRight, whatsapp: MessageCircle, backspace: Delete,
  trash: Trash2, edit: Pencil, plus: Plus, boxplus: PackagePlus, history: History, user: User, more: Ellipsis,
  resumen: LayoutDashboard, truck: Truck, compras: ClipboardList, users: Users, pause: Pause, tag: Tag, download: Download, percent: Percent, boxes: Boxes, building: Building2, file: FileText, keyboard: Keyboard, clock: Clock, play: Play, shield: ShieldCheck, calc: Calculator, trend: TrendingUp, settings: Settings, dots: MoreVertical,
  logout: LogOut, check: Check, receipt: Receipt, swap: Repeat, lock: Lock, close: X, alert: TriangleAlert, next: ArrowRight, up: ChevronUp,
}
export function Icon({ name, className = 'w-5 h-5', stroke = 2 }: { name: string; className?: string; stroke?: number }) {
  const C = MAP[name] ?? Package
  return <C className={className} strokeWidth={stroke} aria-hidden />
}

/** Logo SYNTECH: palabra en negrita con el punto violeta de la marca. `dark` = sobre fondo oscuro. */
export function SyntechLogo({ className = 'text-[22px]', dark = true }: { className?: string; dark?: boolean }) {
  return (
    <span className={`${className} font-sans font-extrabold tracking-[-0.045em] leading-none select-none ${dark ? 'text-white' : 'text-midnight'}`} aria-label="SYNTECH">
      SYNTECH<span className="text-brand">.</span>
    </span>
  )
}

/** Marca compacta (cuadro negro con la S y el punto), para íconos y espacios chicos. */
export function BrandMark({ className = 'w-10 h-10' }: { className?: string }) {
  return (
    <div className={`${className} rounded-xl bg-black flex items-center justify-center shrink-0 font-sans font-extrabold text-white text-[1.1em] tracking-tighter`} aria-label="SYNTECH">
      <span style={{ fontSize: '55%' }}>S<span className="text-brand">.</span></span>
    </div>
  )
}

/* ───────── Producto: ícono de línea sobre una ficha de color ───────── */
const PRODUCT: Record<string, { C: LucideIcon; tone: string }> = {
  pan: { C: Croissant, tone: 'bg-amber-50 text-amber-600' },
  leche: { C: Milk, tone: 'bg-sky-50 text-sky-600' },
  huevos: { C: Egg, tone: 'bg-orange-50 text-orange-500' },
  bebida: { C: CupSoda, tone: 'bg-rose-50 text-rose-500' },
  arroz: { C: Wheat, tone: 'bg-yellow-50 text-yellow-600' },
  aceite: { C: Droplet, tone: 'bg-lime-50 text-lime-600' },
  cafe: { C: Coffee, tone: 'bg-stone-100 text-stone-600' },
  generico: { C: Package, tone: 'bg-electricSoft text-electric' },
}
export const ProductArt = ({ icon, className = 'w-12 h-12' }: { icon: string; className?: string }) => {
  const { C, tone } = PRODUCT[icon] ?? PRODUCT.generico
  return <div className={`${className} ${tone} rounded-xl flex items-center justify-center`}><C className="w-1/2 h-1/2" strokeWidth={2} aria-hidden /></div>
}
