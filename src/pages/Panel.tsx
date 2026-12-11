import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/store'
import { clp, qtyLabel, relTime } from '../lib/format'
import { byDay, byHour, byMethod, closedShiftsWithDiff, fiadoByStore, lowStock, salesInRange, statsByStore, topProducts, type Range } from '../lib/analytics'

const GREEN = '#0F9D76', CORAL = '#FF7A59'
const fmtK = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))

export default function Panel() {
  const stores = useApp(s => s.stores).filter(s => s.active)
  const { sales, saleItems, products, customers, shifts } = useApp()
  const [range, setRange] = useState<Range>('hoy')
  const [scope, setScope] = useState<string>('all')
  const ids = scope === 'all' ? stores.map(s => s.id) : [scope]

  const d = useMemo(() => {
    const rs = salesInRange(sales, range, ids)
    const stats = statsByStore(rs, saleItems, ids)
    const total = rs.reduce((a, s) => a + s.total, 0)
    const margin = stats.reduce((a, s) => a + s.margin, 0)
    const days = range === '30d' ? 30 : 7
    return {
      rs, stats, total, margin, count: rs.length, ticket: rs.length ? Math.round(total / rs.length) : 0,
      methods: byMethod(rs), series: (range === 'hoy' ? byHour(rs) : byDay(rs, days)) as { label: string; total: number }[],
      top: topProducts(rs, saleItems), low: lowStock(products, ids).slice(0, 8), fiado: fiadoByStore(customers, ids),
      diffs: closedShiftsWithDiff(shifts, ids).filter(s => s.counted_cash !== s.expected_cash).slice(0, 5),
    }
  }, [sales, saleItems, products, customers, shifts, range, scope, stores.length])

  const nameOf = (id: string) => stores.find(s => s.id === id)?.name ?? ''
  const Kpi = ({ l, v, tone }: { l: string; v: string; tone?: boolean }) => (
    <div className={`bodega-card p-3.5 ${tone ? '!bg-bodega-ink !border-bodega-ink text-white' : ''}`}><p className={`text-[12px] font-bold ${tone ? 'text-white/70' : 'text-bodega-muted'}`}>{l}</p><p className="text-[22px] font-extrabold leading-tight">{v}</p></div>
  )

  return (
    <div className="px-5 pt-3 pb-10 max-w-5xl mx-auto">
      <h1 className="text-[28px] font-extrabold mb-3">Panel del dueño</h1>
      <div className="flex flex-wrap gap-2 mb-3">
        <div className="flex bg-white border border-bodega-border rounded-full p-1">
          {([['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días']] as const).map(([r, l]) => <button key={r} onClick={() => setRange(r)} className={`px-3.5 py-1.5 rounded-full text-[13px] font-bold ${range === r ? 'bg-bodega-green text-white' : 'text-bodega-muted'}`}>{l}</button>)}
        </div>
        <select value={scope} onChange={e => setScope(e.target.value)} className="min-h-[40px] px-3 rounded-full bg-white border border-bodega-border text-[13px] font-bold">
          <option value="all">Todas las bodegas</option>{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select>
      </div>

      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-3">
        <Kpi l="Ventas" v={clp(d.total)} tone /><Kpi l="N° de ventas" v={String(d.count)} /><Kpi l="Ticket promedio" v={clp(d.ticket)} /><Kpi l="Margen estimado" v={clp(d.margin)} />
      </div>

      <div className="grid md:grid-cols-2 gap-3">
        <Card title={range === 'hoy' ? 'Ventas por hora' : 'Ventas por día'}>
          <ResponsiveContainer width="100%" height={200}>
            {range === 'hoy' ? (
              <BarChart data={d.series}><CartesianGrid vertical={false} stroke="#ECE8E1" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={1} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Bar dataKey="total" fill={GREEN} radius={[6, 6, 0, 0]} /></BarChart>
            ) : (
              <LineChart data={d.series}><CartesianGrid vertical={false} stroke="#ECE8E1" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={range === '30d' ? 4 : 0} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Line type="monotone" dataKey="total" stroke={GREEN} strokeWidth={3} dot={false} /></LineChart>
            )}
          </ResponsiveContainer>
        </Card>

        <Card title="Comparar bodegas">
          <div className="space-y-2.5">
            {d.stats.map(s => {
              const max = Math.max(1, ...d.stats.map(x => x.total))
              return (
                <div key={s.storeId}>
                  <div className="flex justify-between text-[13px] mb-1"><b className="truncate pr-2">{nameOf(s.storeId)}</b><b>{clp(s.total)}</b></div>
                  <div className="h-2.5 rounded-full bg-bodega-bg overflow-hidden"><div className="h-full rounded-full bg-bodega-green" style={{ width: `${(s.total / max) * 100}%` }} /></div>
                  <p className="text-[11px] text-bodega-muted mt-1">{s.count} ventas · ticket {clp(s.ticket)} · margen {clp(s.margin)}</p>
                </div>
              )
            })}
          </div>
        </Card>

        <Card title="Medios de pago">
          <div className="space-y-1.5">
            {(Object.entries(d.methods) as [string, number][]).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 text-[13px]"><span className="w-24 capitalize font-semibold text-bodega-muted">{k}</span><div className="flex-1 h-2.5 rounded-full bg-bodega-bg overflow-hidden"><div className={`h-full rounded-full ${k === 'fiado' ? 'bg-bodega-coral' : 'bg-bodega-green'}`} style={{ width: `${d.total ? (v / d.total) * 100 : 0}%` }} /></div><b className="w-20 text-right">{clp(v)}</b></div>
            ))}
          </div>
        </Card>

        <Card title="Más vendidos">
          {d.top.length ? d.top.map((t, i) => <div key={t.name} className="flex justify-between text-[13px] py-1.5 border-b border-bodega-bg last:border-0"><span><b>{i + 1}.</b> {t.name}</span><span className="text-bodega-muted">{qtyLabel(t.qty)} · <b className="text-bodega-ink">{clp(t.total)}</b></span></div>) : <Empty />}
        </Card>

        <Card title="Queda poco stock">
          {d.low.length ? d.low.map(p => <div key={p.id} className="flex justify-between text-[13px] py-1.5 border-b border-bodega-bg last:border-0"><span>{p.name}{scope === 'all' && <span className="text-bodega-muted"> · {nameOf(p.store_id)}</span>}</span><b className={p.stock <= 0 ? 'text-[#C83E21]' : 'text-bodega-coral'}>{p.stock <= 0 ? 'Sin stock' : `${qtyLabel(p.stock)} ${p.unit}`}</b></div>) : <Empty text="Todo con stock suficiente" />}
        </Card>

        <Card title="Fiado pendiente">
          {d.fiado.map(f => <div key={f.storeId} className="flex justify-between text-[13px] py-1.5"><span>{nameOf(f.storeId)}</span><b className="text-bodega-coral">{clp(f.debt)}</b></div>)}
          <div className="mt-2 space-y-1">
            {customers.filter(c => ids.includes(c.store_id) && c.debt > 0).sort((a, b) => b.debt - a.debt).slice(0, 5).map(c => <div key={c.id} className="flex justify-between text-[12px] text-bodega-muted"><span>{c.name}</span><span>{clp(c.debt)}</span></div>)}
          </div>
        </Card>

        <Card title="Cierres de caja con diferencia" wide>
          {d.diffs.length ? d.diffs.map(s => { const diff = (s.counted_cash ?? 0) - (s.expected_cash ?? 0); return <div key={s.id} className="flex justify-between text-[13px] py-1.5 border-b border-bodega-bg last:border-0"><span>{relTime(s.closed_at!)} · {nameOf(s.store_id)} · {s.staff_name}</span><b className={diff < 0 ? 'text-bodega-coral' : 'text-bodega-greenDark'}>{diff < 0 ? 'Falta ' : 'Sobra '}{clp(Math.abs(diff))}</b></div> }) : <Empty text="Sin diferencias recientes" />}
        </Card>
      </div>
    </div>
  )
}
const Card = ({ title, children, wide }: { title: string; children: React.ReactNode; wide?: boolean }) => (
  <section className={`bodega-card p-4 ${wide ? 'md:col-span-2' : ''}`}><h2 className="text-[14px] font-extrabold mb-2.5">{title}</h2>{children}</section>
)
const Empty = ({ text = 'Sin datos en este período' }: { text?: string }) => <p className="text-[13px] text-bodega-muted">{text}</p>
void CORAL
