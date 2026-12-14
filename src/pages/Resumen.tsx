import { useMemo } from 'react'
import { Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp, selectStore } from '../state/store'
import { Icon } from '../ui/kit'
import { clp, qtyLabel, relTime } from '../lib/format'
import { debtAging } from '../lib/aging'
import { salesInRange, statsByStore } from '../lib/analytics'
import { inventoryAlerts } from '../lib/alerts'
import type { NavId } from '../nav'

/** Panel ejecutivo diario de la bodega activa. */
export default function Resumen({ go }: { go: (id: NavId) => void }) {
  const store = useApp(selectStore)!
  const sales = useApp(s => s.sales), saleItems = useApp(s => s.saleItems), products = useApp(s => s.products), customers = useApp(s => s.customers)
  const lots = useApp(s => s.lots), purchases = useApp(s => s.purchases), payables = useApp(s => s.payables), suppliers = useApp(s => s.suppliers)
  const fiado = useApp(s => s.fiado), cashMovs = useApp(s => s.cashMovs), shifts = useApp(s => s.shifts)

  const d = useMemo(() => {
    const ids = [store.id]
    const today = salesInRange(sales, 'hoy', ids)
    const t = statsByStore(today, saleItems, ids)[0]
    const week = salesInRange(sales, '7d', ids)
    const days: { label: string; ventas: number; margen: number; key: string }[] = []
    for (let i = 6; i >= 0; i--) { const x = new Date(); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - i); days.push({ key: x.toDateString(), label: `${x.getDate()}/${x.getMonth() + 1}`, ventas: 0, margen: 0 }) }
    for (const s of week) {
      const o = days.find(x => x.key === new Date(s.created_at).toDateString()); if (!o) continue
      o.ventas += s.total
      o.margen += saleItems.filter(i => i.sale_id === s.id).reduce((a, i) => a + (i.price - i.cost) * i.qty, 0) - (s.discount ?? 0)
    }
    const mine = products.filter(p => p.store_id === store.id && p.active)
    const out = mine.filter(p => p.stock <= 0), low = mine.filter(p => p.stock > 0 && p.stock <= p.min_stock)
    const late = customers.filter(c => c.store_id === store.id && c.debt > 0).map(c => ({ c, a: debtAging(fiado.filter(f => f.customer_id === c.id)) })).filter(x => x.a.oldestDays > 30).sort((a, b) => b.a.oldestDays - a.a.oldestDays)
    const open = shifts.find(x => x.store_id === store.id && !x.closed_at)
    const feed = [
      ...sales.filter(s => s.store_id === store.id).slice(-12).map(s => ({ at: s.created_at, text: `${s.voided ? 'Venta anulada' : 'Venta'} ${clp(s.total)} · ${s.staff_name}`, tone: s.voided ? 'crit' : 'ok' })),
      ...fiado.filter(f => f.store_id === store.id && f.type === 'abono').slice(-6).map(f => ({ at: f.created_at, text: `Abono ${clp(f.amount)} de ${customers.find(c => c.id === f.customer_id)?.name ?? 'cliente'}`, tone: 'ok' })),
      ...cashMovs.filter(m => m.store_id === store.id).slice(-6).map(m => ({ at: m.created_at, text: `${m.type[0].toUpperCase() + m.type.slice(1)} de caja ${clp(m.amount)}${m.note ? ` · ${m.note}` : ''}`, tone: m.type === 'ingreso' ? 'ok' : 'warn' })),
    ].sort((a, b) => (a.at < b.at ? 1 : -1)).slice(0, 8)
    return { t, days, out, low, late, open, feed }
  }, [sales, saleItems, products, customers, fiado, cashMovs, shifts, store.id])

  const Kpi = ({ l, v, sub, dark }: { l: string; v: string; sub?: string; dark?: boolean }) => (
    <div className={`bodega-card p-4 ${dark ? '!bg-midnight !border-midnight text-white' : ''}`}><p className={`text-[12px] font-semibold ${dark ? 'text-white/70' : 'text-muted'}`}>{l}</p><p className="text-[24px] font-extrabold font-display leading-tight">{v}</p>{sub && <p className={`text-[11px] ${dark ? 'text-white/60' : 'text-muted'}`}>{sub}</p>}</div>
  )
  const extra: Alert[] = useMemo(() => inventoryAlerts({ storeId: store.id, lots, products, purchases, payables, suppliers }), [store.id, lots, products, purchases, payables, suppliers])
  type Alert = { id: string; tone: 'crit' | 'warn'; title: string; detail: string; to: NavId }
  const list: Alert[] = [
    ...(d.out.length ? [{ id: 'out', tone: 'crit' as const, title: `${d.out.length} producto${d.out.length > 1 ? 's' : ''} agotado${d.out.length > 1 ? 's' : ''}`, detail: d.out.slice(0, 3).map(p => p.name).join(', '), to: 'productos' as NavId }] : []),
    ...(d.low.length ? [{ id: 'low', tone: 'warn' as const, title: `${d.low.length} con poco stock`, detail: d.low.slice(0, 3).map(p => `${p.name} (${qtyLabel(p.stock)})`).join(', '), to: 'productos' as NavId }] : []),
    ...(d.late.length ? [{ id: 'late', tone: 'crit' as const, title: `${d.late.length} fiado${d.late.length > 1 ? 's' : ''} atrasado${d.late.length > 1 ? 's' : ''} (+30 días)`, detail: d.late.slice(0, 3).map(x => `${x.c.name} ${clp(x.c.debt)}`).join(', '), to: 'clientes' as NavId }] : []),
    ...extra,
    ...(!d.open ? [{ id: 'shift', tone: 'warn' as const, title: 'La caja está cerrada', detail: 'Abre un turno para poder vender.', to: 'caja' as NavId }] : []),
  ]

  return (
    <div className="px-5 pt-3 pb-10 max-w-5xl mx-auto">
      <div className="mb-3"><h1 className="text-[26px] font-extrabold">Resumen</h1><p className="text-[13px] text-muted font-medium">{store.name} · hoy</p></div>
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Kpi dark l="Ventas de hoy" v={clp(d.t.total)} sub={`${d.t.count} ventas`} /><Kpi l="Margen estimado" v={clp(d.t.margin)} sub={d.t.total ? `${Math.round((d.t.margin / d.t.total) * 100)}% de las ventas` : ' '} />
        <Kpi l="Ticket promedio" v={clp(d.t.ticket)} /><Kpi l="Fiado por cobrar" v={clp(customers.filter(c => c.store_id === store.id).reduce((a, c) => a + c.debt, 0))} />
      </div>
      <div className="grid md:grid-cols-3 gap-3">
        <section className="bodega-card p-4 md:col-span-2">
          <h2 className="text-[14px] font-extrabold mb-2.5">Ventas vs. margen · 7 días</h2>
          <ResponsiveContainer width="100%" height={210}>
            <ComposedChart data={d.days}><CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="label" tick={{ fontSize: 11 }} /><YAxis tickFormatter={v => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))} tick={{ fontSize: 11 }} width={36} />
              <Tooltip formatter={(v) => clp(Number(v))} /><Bar dataKey="ventas" name="Ventas" fill="#326BE6" radius={[6, 6, 0, 0]} /><Line type="monotone" dataKey="margen" name="Margen" stroke="#906AF3" strokeWidth={3} dot={false} /></ComposedChart>
          </ResponsiveContainer>
        </section>
        <section className="bodega-card p-4">
          <h2 className="text-[14px] font-extrabold mb-2.5">Alertas</h2>
          <div className="space-y-2">
            {list.map(a => (
              <button key={a.id} onClick={() => go(a.to)} className="pressable w-full text-left flex gap-2.5 rounded-xl p-2.5 bg-canvas">
                <span className={`mt-0.5 shrink-0 ${a.tone === 'crit' ? 'text-crit' : 'text-warn'}`}><Icon name="alert" className="w-4 h-4" /></span>
                <span className="min-w-0"><span className="block text-[13px] font-bold">{a.title}</span><span className="block text-[12px] text-muted truncate">{a.detail}</span></span>
              </button>
            ))}
            {!list.length && <p className="text-[13px] text-muted">Sin alertas. Todo en orden.</p>}
          </div>
        </section>
        <section className="bodega-card p-4 md:col-span-3">
          <h2 className="text-[14px] font-extrabold mb-2">Últimos movimientos</h2>
          {d.feed.map((f, i) => <div key={i} className="flex justify-between gap-3 text-[13px] py-1.5 border-b border-canvas last:border-0"><span className="min-w-0 truncate">{f.text}</span><span className="text-muted shrink-0">{relTime(f.at)}</span></div>)}
          {!d.feed.length && <p className="text-[13px] text-muted">Aún no hay movimientos hoy.</p>}
        </section>
      </div>
    </div>
  )
}
