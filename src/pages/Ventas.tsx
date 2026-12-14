import { useMemo, useState } from 'react'
import { useApp, selectStaff, selectStore } from '../state/store'
import { Icon, Sheet } from '../ui/kit'
import { ReceiptSheet } from '../ui/Receipt'
import { clp, folio, qtyLabel } from '../lib/format'
import { paymentsOf } from '../lib/cash'
import { debtAging } from '../lib/aging'
import { inventoryAlerts } from '../lib/alerts'
import { METHOD_LABEL, type Sale } from '../lib/types'
import type { NavId } from '../nav'

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const hhmm = (iso: string) => new Date(iso).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })

/** Ventas del día de la bodega: lo vendido, lo que vendió cada persona y los movimientos con su detalle y comprobante. Para jefe y vendedores. */
export default function Ventas({ go }: { go: (id: NavId) => void }) {
  const store = useApp(selectStore)!
  const boss = useApp(selectStaff).role !== 'cashier'
  const sales = useApp(s => s.sales), items = useApp(s => s.saleItems), pays = useApp(s => s.salePayments), customers = useApp(s => s.customers)
  const products = useApp(s => s.products), fiado = useApp(s => s.fiado), lots = useApp(s => s.lots), purchases = useApp(s => s.purchases), payables = useApp(s => s.payables), suppliers = useApp(s => s.suppliers)
  const [day, setDay] = useState(ymd(new Date()))
  const [open, setOpen] = useState<Sale | null>(null); const [rec, setRec] = useState(false)
  const isToday = day === ymd(new Date())
  const shift = (n: number) => { const x = new Date(day + 'T12:00:00'); x.setDate(x.getDate() + n); const v = ymd(x); if (v <= ymd(new Date())) setDay(v) }

  const d = useMemo(() => {
    const mine = sales.filter(s => s.store_id === store.id && ymd(new Date(s.created_at)) === day).sort((a, b) => (a.created_at < b.created_at ? 1 : -1))
    const ok = mine.filter(s => !s.voided)
    const total = ok.reduce((a, s) => a + s.total, 0)
    const margin = ok.reduce((a, s) => a + items.filter(i => i.sale_id === s.id).reduce((m, i) => m + (i.price - i.cost) * i.qty, 0) - (s.discount ?? 0), 0)
    const fiadoDay = ok.reduce((a, s) => a + paymentsOf(s, pays).filter(p => p.method === 'fiado').reduce((m, p) => m + p.amount, 0), 0)
    const byPerson = new Map<string, { n: number; total: number }>()
    for (const s of ok) { const o = byPerson.get(s.staff_name) ?? { n: 0, total: 0 }; o.n++; o.total += s.total; byPerson.set(s.staff_name, o) }
    const people = [...byPerson.entries()].map(([name, v]) => ({ name, ...v })).sort((a, b) => b.total - a.total)
    return { mine, ok, total, margin, fiadoDay, people }
  }, [sales, items, pays, store.id, day])

  // Avisos para el jefe: agotados, poco stock, fiados atrasados, vencimientos, órdenes y pagos a proveedores
  const alerts = useMemo(() => {
    if (!boss) return []
    const mine = products.filter(p => p.store_id === store.id && p.active)
    const out = mine.filter(p => p.stock <= 0), low = mine.filter(p => p.stock > 0 && p.stock <= p.min_stock)
    const late = customers.filter(c => c.store_id === store.id && c.debt > 0).map(c => ({ c, a: debtAging(fiado.filter(f => f.customer_id === c.id)) })).filter(x => x.a.oldestDays > 30)
    return [
      ...(out.length ? [{ id: 'out', tone: 'crit' as const, title: `${out.length} producto${out.length > 1 ? 's' : ''} agotado${out.length > 1 ? 's' : ''}`, detail: out.slice(0, 3).map(p => p.name).join(', '), to: 'productos' as NavId }] : []),
      ...(low.length ? [{ id: 'low', tone: 'warn' as const, title: `${low.length} con poco stock`, detail: low.slice(0, 3).map(p => `${p.name} (${qtyLabel(p.stock)})`).join(', '), to: 'productos' as NavId }] : []),
      ...(late.length ? [{ id: 'late', tone: 'crit' as const, title: `${late.length} fiado${late.length > 1 ? 's' : ''} atrasado${late.length > 1 ? 's' : ''} (+30 días)`, detail: late.slice(0, 3).map(x => `${x.c.name} ${clp(x.c.debt)}`).join(', '), to: 'clientes' as NavId }] : []),
      ...inventoryAlerts({ storeId: store.id, lots, products, purchases, payables, suppliers }),
    ]
  }, [boss, products, customers, fiado, lots, purchases, payables, suppliers, store.id])

  const Kpi = ({ l, v, sub, dark }: { l: string; v: string; sub?: string; dark?: boolean }) => (
    <div className={`bodega-card p-4 ${dark ? '!bg-midnight !border-midnight text-white' : ''}`}><p className={`text-[12px] font-semibold ${dark ? 'text-white/70' : 'text-muted'}`}>{l}</p><p className="text-[24px] font-extrabold font-display leading-tight">{v}</p>{sub && <p className={`text-[11px] ${dark ? 'text-white/60' : 'text-muted'}`}>{sub}</p>}</div>
  )
  const methodOf = (s: Sale) => { const p = paymentsOf(s, pays); return p.length > 1 ? 'Pago mixto' : METHOD_LABEL[p[0]?.method ?? s.method] }

  return (
    <div className="px-5 pt-3 pb-10 max-w-5xl mx-auto">
      <div className="flex items-end justify-between gap-3 mb-3">
        <div><h1 className="text-[26px] font-extrabold">Ventas</h1><p className="text-[13px] text-muted font-medium">{store.name} · {isToday ? 'hoy' : new Date(day + 'T00:00:00').toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric', month: 'long' })}</p></div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button aria-label="Día anterior" onClick={() => shift(-1)} className="pressable w-11 h-11 rounded-xl bg-white border border-line flex items-center justify-center text-[20px] font-bold">‹</button>
          <label className="relative min-h-[44px] px-4 rounded-xl bg-white border border-line flex items-center gap-2 text-[14px] font-bold cursor-pointer">
            <Icon name="clock" className="w-4 h-4 text-electric" />{isToday ? 'Hoy' : new Date(day + 'T00:00:00').toLocaleDateString('es-CL', { day: 'numeric', month: 'short' })}
            <input type="date" aria-label="Elegir día" className="absolute inset-0 opacity-0 w-full h-full cursor-pointer" value={day} max={ymd(new Date())} onChange={e => e.target.value && setDay(e.target.value)} />
          </label>
          <button aria-label="Día siguiente" disabled={isToday} onClick={() => shift(1)} className="pressable w-11 h-11 rounded-xl bg-white border border-line flex items-center justify-center text-[20px] font-bold disabled:opacity-30">›</button>
        </div>
      </div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Kpi dark l={isToday ? 'Vendido hoy' : 'Vendido'} v={clp(d.total)} sub={`${d.ok.length} venta${d.ok.length === 1 ? '' : 's'}`} />
        <Kpi l="Ticket promedio" v={clp(d.ok.length ? Math.round(d.total / d.ok.length) : 0)} />
        {boss ? <Kpi l="Margen estimado" v={clp(Math.round(d.margin))} sub={d.total ? `${Math.round((d.margin / d.total) * 100)}% de las ventas` : ' '} /> : <Kpi l="Fiado del día" v={clp(d.fiadoDay)} />}
        <Kpi l="Anuladas" v={String(d.mine.length - d.ok.length)} />
      </div>
      <div className="grid md:grid-cols-3 gap-3">
        <section className="bodega-card p-4">
          <h2 className="text-[14px] font-extrabold mb-2.5">Lo que vendió cada persona</h2>
          <div className="space-y-2.5">
            {d.people.map(p => (
              <div key={p.name}>
                <div className="flex justify-between text-[13px] font-bold"><span className="truncate">{p.name}</span><span>{clp(p.total)}</span></div>
                <div className="h-1.5 rounded-full bg-canvas mt-1 overflow-hidden"><div className="h-full bg-electric rounded-full" style={{ width: `${d.total ? Math.max(4, (p.total / d.total) * 100) : 0}%` }} /></div>
                <p className="text-[11px] text-muted font-medium mt-0.5">{p.n} venta{p.n === 1 ? '' : 's'}</p>
              </div>
            ))}
            {!d.people.length && <p className="text-[13px] text-muted">Sin ventas este día.</p>}
          </div>
        </section>
        <section className="bodega-card p-4 md:col-span-2">
          <h2 className="text-[14px] font-extrabold mb-2">Movimientos</h2>
          <div className="divide-y divide-canvas">
            {d.mine.map(s => (
              <button key={s.id} onClick={() => setOpen(s)} className="pressable w-full flex items-center gap-3 py-2.5 text-left">
                <span className="w-12 shrink-0 text-[12px] font-bold text-muted">{hhmm(s.created_at)}</span>
                <span className="min-w-0 flex-1"><span className="block text-[14px] font-bold truncate">{s.staff_name} · {methodOf(s)}</span><span className="block text-[12px] text-muted font-medium">N° {folio(s.id)}{s.customer_id ? ` · ${customers.find(c => c.id === s.customer_id)?.name ?? ''}` : ''}</span></span>
                {s.voided && <span className="text-[10px] font-extrabold bg-critSoft text-crit px-2 py-0.5 rounded-full">Anulada</span>}
                <span className={`font-extrabold text-[15px] ${s.voided ? 'line-through text-muted' : ''}`}>{clp(s.total)}</span>
                <Icon name="chevron" className="w-4 h-4 text-muted -rotate-90" />
              </button>
            ))}
            {!d.mine.length && <p className="text-[13px] text-muted py-2">No hay movimientos este día.</p>}
          </div>
        </section>
        {boss && isToday && (
          <section className="bodega-card p-4 md:col-span-3">
            <h2 className="text-[14px] font-extrabold mb-2.5">Avisos</h2>
            <div className="grid md:grid-cols-2 gap-2">
              {alerts.map(a => (
                <button key={a.id} onClick={() => go(a.to)} className="pressable text-left flex gap-2.5 rounded-xl p-2.5 bg-canvas">
                  <span className={`mt-0.5 shrink-0 ${a.tone === 'crit' ? 'text-crit' : 'text-warn'}`}><Icon name="alert" className="w-4 h-4" /></span>
                  <span className="min-w-0"><span className="block text-[13px] font-bold">{a.title}</span><span className="block text-[12px] text-muted truncate">{a.detail}</span></span>
                </button>
              ))}
              {!alerts.length && <p className="text-[13px] text-muted">Sin avisos. Todo en orden.</p>}
            </div>
          </section>
        )}
      </div>

      {open && <Detail sale={open} onClose={() => setOpen(null)} onReceipt={() => setRec(true)} />}
      {open && <ReceiptSheet sale={open} open={rec} onClose={() => setRec(false)} />}
    </div>
  )
}

function Detail({ sale, onClose, onReceipt }: { sale: Sale; onClose: () => void; onReceipt: () => void }) {
  const items = useApp(s => s.saleItems).filter(i => i.sale_id === sale.id)
  const pays = paymentsOf(sale, useApp(s => s.salePayments))
  const customer = useApp(s => s.customers.find(c => c.id === sale.customer_id))
  return (
    <Sheet open onClose={onClose}>
      <p className="text-[12px] font-bold text-muted">N° {folio(sale.id)} · {new Date(sale.created_at).toLocaleString('es-CL')}</p>
      <h3 className="text-[22px] font-extrabold">{clp(sale.total)}{sale.voided && <span className="ml-2 text-[11px] font-extrabold bg-critSoft text-crit px-2 py-0.5 rounded-full align-middle">Anulada</span>}</h3>
      <p className="text-[13px] text-muted font-medium mb-3">Atendió {sale.staff_name}{customer ? ` · Cliente ${customer.name}` : ''}</p>
      <div className="rounded-xl bg-canvas p-3 space-y-1.5 mb-3 max-h-[34dvh] overflow-y-auto no-scrollbar">
        {items.map(i => <div key={i.id} className="flex justify-between gap-3 text-[14px]"><span className="font-semibold">{qtyLabel(i.qty)} × {i.name}</span><span className="font-bold">{clp(i.price * i.qty)}</span></div>)}
        {sale.discount ? <div className="flex justify-between text-[13px] text-muted"><span>Descuento</span><span>-{clp(sale.discount)}</span></div> : null}
      </div>
      <div className="space-y-1 mb-4">{pays.map(p => <div key={p.method} className="flex justify-between text-[13px]"><span className="text-muted font-semibold">{METHOD_LABEL[p.method]}</span><span className="font-bold">{clp(p.amount)}</span></div>)}</div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cerrar</button><button className="btn-primary" onClick={onReceipt}><Icon name="receipt" className="w-4 h-4" />Comprobante</button></div>
    </Sheet>
  )
}
