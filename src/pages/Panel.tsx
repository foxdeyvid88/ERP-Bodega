import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/store'
import { Icon } from '../ui/kit'
import type { NavId } from '../nav'
import { clp, qtyLabel, relTime } from '../lib/format'
import { byDay, byHour, byMethod, closedShiftsWithDiff, fiadoByStore, lowStock, salesInRange, statsByStore, topProducts, productPerformance, stagnant, toCsv, salesInRange as sir, type Range } from '../lib/analytics'

const GREEN = '#326BE6', CORAL = '#35C6D9'
const fmtK = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))

export default function Panel({ go }: { go?: (id: NavId) => void }) {
  const stores = useApp(s => s.stores).filter(s => s.active)
  const sales = useApp(s => s.sales), saleItems = useApp(s => s.saleItems), products = useApp(s => s.products), customers = useApp(s => s.customers)
  const shifts = useApp(s => s.shifts), salePayments = useApp(s => s.salePayments)
  const [range, setRange] = useState<Range>('hoy')
  const [scope, setScope] = useState<string>('all')
  const ids = scope === 'all' ? stores.map(s => s.id) : [scope]

  const d = useMemo(() => {
    const rs = salesInRange(sales, range, ids)
    const stats = statsByStore(rs, saleItems, ids)
    const total = rs.reduce((a, s) => a + s.total, 0)
    const margin = stats.reduce((a, s) => a + s.margin, 0)
    const days = range === '30d' ? 30 : 7
    const perf = productPerformance(rs, saleItems, products.filter(p => ids.includes(p.store_id))).filter(p => p.qty > 0).sort((a, b) => b.profit - a.profit)
    return {
      rs, stats, total, margin, count: rs.length, ticket: rs.length ? Math.round(total / rs.length) : 0,
      methods: byMethod(rs, salePayments), series: (range === 'hoy' ? byHour(rs) : byDay(rs, days)) as { label: string; total: number }[],
      top: topProducts(rs, saleItems), low: lowStock(products, ids).slice(0, 8), fiado: fiadoByStore(customers, ids),
      perf, dead: stagnant(productPerformance(sir(sales, '30d', ids), saleItems, products.filter(p => ids.includes(p.store_id)))),
      diffs: closedShiftsWithDiff(shifts, ids).filter(s => s.counted_cash !== s.expected_cash).slice(0, 5),
    }
  }, [sales, saleItems, salePayments, products, customers, shifts, range, scope, stores.length])

  const exportCsv = () => {
    const rows: (string | number)[][] = [['SKU', 'Producto', 'Unidades', 'Ventas', 'Costo', 'Utilidad', 'Margen %', 'Stock', 'Rotación'], ...d.perf.map(p => [p.sku, p.name, p.qty, p.revenue, p.cost, p.profit, p.marginPct, p.stock, p.rotation ?? ''])]
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = `reporte-${range}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url)
  }

  const nameOf = (id: string) => stores.find(s => s.id === id)?.name ?? ''
  const Kpi = ({ l, v, tone }: { l: string; v: string; tone?: boolean }) => (
    <div className={`bodega-card p-3.5 ${tone ? '!bg-midnight !border-midnight text-white' : ''}`}><p className={`text-[12px] font-bold ${tone ? 'text-white/70' : 'text-muted'}`}>{l}</p><p className="text-[22px] font-extrabold leading-tight">{v}</p></div>
  )

  return (
    <div id="report" className="px-5 pt-3 pb-10 max-w-5xl mx-auto">
      <h1 className="text-[26px] font-extrabold mb-3">Análisis y reportes</h1>
      <div className="flex flex-wrap gap-2 mb-3 no-print">
        <div className="flex bg-white border border-line rounded-full p-1">
          {([['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días']] as const).map(([r, l]) => <button key={r} onClick={() => setRange(r)} className={`px-3.5 py-1.5 rounded-full text-[13px] font-bold ${range === r ? 'bg-electric text-white' : 'text-muted'}`}>{l}</button>)}
        </div>
        <select value={scope} onChange={e => setScope(e.target.value)} className="min-h-[40px] px-3 rounded-full bg-white border border-line text-[13px] font-bold">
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
              <BarChart data={d.series}><CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={1} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Bar dataKey="total" fill={GREEN} radius={[6, 6, 0, 0]} /></BarChart>
            ) : (
              <LineChart data={d.series}><CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={range === '30d' ? 4 : 0} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Line type="monotone" dataKey="total" stroke={GREEN} strokeWidth={3} dot={false} /></LineChart>
            )}
          </ResponsiveContainer>
        </Card>

        <Card title="Comparar bodegas" wide>
          <div className="grid sm:grid-cols-2 gap-3">
            {d.stats.map(s => {
              const best = Math.max(...d.stats.map(x => x.total))
              return (
                <div key={s.storeId} className={`rounded-2xl border-2 p-4 text-center ${s.total === best && d.stats.length > 1 && best > 0 ? 'border-electric bg-electricSoft/40' : 'border-line'}`}>
                  <p className="text-[17px] font-extrabold">{nameOf(s.storeId)}</p>
                  <p className="text-[13px] font-semibold text-muted mt-2">Vendió</p>
                  <p className="text-[28px] font-extrabold leading-tight">{clp(s.total)}</p>
                  <p className="text-[13px] font-semibold text-muted mt-2">Ganó (ganancia)</p>
                  <p className="text-[28px] font-extrabold leading-tight text-electricDark">{clp(s.margin)}</p>
                  <p className="text-[12px] text-muted mt-2">{s.count} ventas</p>
                  {s.total === best && d.stats.length > 1 && best > 0 && <span className="inline-block mt-2 bg-electric text-white text-[12px] font-extrabold px-3 py-1 rounded-full">Vendió más</span>}
                </div>
              )
            })}
          </div>
        </Card>

        <Card title="Medios de pago">
          <div className="space-y-1.5">
            {(Object.entries(d.methods) as [string, number][]).map(([k, v]) => (
              <div key={k} className="flex items-center gap-2 text-[13px]"><span className="w-24 capitalize font-semibold text-muted">{k}</span><div className="flex-1 h-2.5 rounded-full bg-canvas overflow-hidden"><div className={`h-full rounded-full ${k === 'fiado' ? 'bg-crit' : 'bg-electric'}`} style={{ width: `${d.total ? (v / d.total) * 100 : 0}%` }} /></div><b className="w-20 text-right">{clp(v)}</b></div>
            ))}
          </div>
        </Card>

        <Card title="Más vendidos">
          {d.top.length ? d.top.map((t, i) => <div key={t.name} className="flex justify-between text-[13px] py-1.5 border-b border-canvas last:border-0"><span><b>{i + 1}.</b> {t.name}</span><span className="text-right"><b className="text-electricDark text-[14px]">{qtyLabel(t.qty)} vendidos</b><span className="block text-[11px] text-muted">{clp(t.total)}</span></span></div>) : <Empty />}
        </Card>

        <Card title="Queda poco stock">
          {d.low.length ? d.low.map(p => <div key={p.id} className="flex justify-between text-[13px] py-1.5 border-b border-canvas last:border-0"><span>{p.name}{scope === 'all' && <span className="text-muted"> · {nameOf(p.store_id)}</span>}</span><b className={p.stock <= 0 ? 'text-[#DC2626]' : 'text-crit'}>{p.stock <= 0 ? 'Sin stock' : `${qtyLabel(p.stock)} ${p.unit}`}</b></div>) : <Empty text="Todo con stock suficiente" />}
        </Card>

        <Card title="Fiado pendiente">
          {d.fiado.map(f => <div key={f.storeId} className="flex justify-between text-[13px] py-1.5"><span>{nameOf(f.storeId)}</span><b className="text-crit">{clp(f.debt)}</b></div>)}
          {go && <button onClick={() => go('clientes')} className="btn-soft w-full mt-3 !min-h-[44px] text-[13px]"><Icon name="fiado" className="w-4 h-4" />Ver quién debe (Clientes y fiados)</button>}
        </Card>

        <Card title="Rentabilidad real por producto" wide>
          {d.perf.length ? (
            <div className="overflow-x-auto"><table className="w-full text-[12px]"><thead><tr className="text-left text-muted"><th className="py-1 pr-2">Producto</th><th className="text-right px-2">Unid.</th><th className="text-right px-2">Ventas</th><th className="text-right px-2">Utilidad</th><th className="text-right px-2">Margen</th><th className="text-right pl-2">Rotación</th></tr></thead>
              <tbody>{d.perf.slice(0, 12).map(p => <tr key={p.id} className="border-t border-canvas"><td className="py-1.5 pr-2 font-semibold">{p.name}</td><td className="text-right px-2">{qtyLabel(p.qty)}</td><td className="text-right px-2">{clp(p.revenue)}</td><td className="text-right px-2 font-bold">{clp(p.profit)}</td><td className={`text-right px-2 font-bold ${p.marginPct < 15 ? 'text-crit' : ''}`}>{p.marginPct}%</td><td className="text-right pl-2">{p.rotation == null ? '—' : `${p.rotation}x`}</td></tr>)}</tbody></table></div>
          ) : <Empty />}
        </Card>

        <Card title="Productos estancados (sin ventas en 30 días)" wide>
          {d.dead.length ? d.dead.slice(0, 8).map(p => <div key={p.id} className="flex justify-between text-[13px] py-1.5 border-b border-canvas last:border-0"><span>{p.name}</span><span className="text-muted">{qtyLabel(p.stock)} en stock · {clp(Math.round(p.stock * (products.find(x => x.id === p.id)?.cost ?? 0)))} inmovilizados</span></div>) : <Empty text="Todo el stock se está moviendo" />}
        </Card>

        <Card title="Cierres de caja con diferencia" wide>
          {d.diffs.length ? d.diffs.map(s => { const diff = (s.counted_cash ?? 0) - (s.expected_cash ?? 0); return <div key={s.id} className="flex justify-between text-[13px] py-1.5 border-b border-canvas last:border-0"><span>{relTime(s.closed_at!)} · {nameOf(s.store_id)}</span><b className={diff < 0 ? 'text-crit' : 'text-electricDark'}>{diff < 0 ? 'Falta ' : 'Sobra '}{clp(Math.abs(diff))}</b></div> }) : <Empty text="Sin diferencias recientes" />}
        </Card>
      </div>
      <div className="flex flex-wrap gap-2 mt-4 no-print">
        <button onClick={exportCsv} className="btn-primary !min-h-[48px] !px-5 text-[14px]"><Icon name="download" className="w-4 h-4" />Descargar Excel</button>
        <button onClick={() => window.print()} className="btn-ghost !min-h-[48px] !px-5 text-[14px]"><Icon name="file" className="w-4 h-4" />Guardar PDF</button>
      </div>
    </div>
  )
}
const Card = ({ title, children, wide }: { title: string; children: React.ReactNode; wide?: boolean }) => (
  <section className={`bodega-card p-4 ${wide ? 'md:col-span-2' : ''}`}><h2 className="text-[14px] font-extrabold mb-2.5">{title}</h2>{children}</section>
)
const Empty = ({ text = 'Sin datos en este período' }: { text?: string }) => <p className="text-[13px] text-muted">{text}</p>
void CORAL
