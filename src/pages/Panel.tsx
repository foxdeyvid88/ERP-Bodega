import { useMemo, useState } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { useApp } from '../state/store'
import { Icon } from '../ui/kit'
import type { NavId } from '../nav'
import { clp, qtyLabel, relTime } from '../lib/format'
import { byDay, byHour, byMethod, closedShiftsWithDiff, fiadoByStore, lowStock, pctChange, previousSales, salesInRange, statsByStore, topProducts, productPerformance, stagnant, toCsv, salesInRange as sir, type Range } from '../lib/analytics'

const GREEN = '#326BE6', CORAL = '#35C6D9'
const fmtK = (v: number) => (v >= 1000 ? `${Math.round(v / 1000)}k` : String(v))

export default function Panel({ go }: { go?: (id: NavId) => void }) {
  const stores = useApp(s => s.stores).filter(s => s.active)
  const sales = useApp(s => s.sales), saleItems = useApp(s => s.saleItems), products = useApp(s => s.products), customers = useApp(s => s.customers)
  const shifts = useApp(s => s.shifts), salePayments = useApp(s => s.salePayments)
  const [range, setRange] = useState<Range>('hoy')
  const [scope, setScope] = useState<string>('all')
  const [more, setMore] = useState(false)
  const ids = scope === 'all' ? stores.map(s => s.id) : [scope]

  const d = useMemo(() => {
    const rs = salesInRange(sales, range, ids)
    const stats = statsByStore(rs, saleItems, ids)
    const total = rs.reduce((a, s) => a + s.total, 0)
    const margin = stats.reduce((a, s) => a + s.margin, 0)
    const days = range === '30d' ? 30 : 7
    const prev = previousSales(sales, range, ids)
    const prevTotal = prev.reduce((a, s) => a + s.total, 0)
    const prevMargin = statsByStore(prev, saleItems, ids).reduce((a, s) => a + s.margin, 0)
    const perf = productPerformance(rs, saleItems, products.filter(p => ids.includes(p.store_id))).filter(p => p.qty > 0).sort((a, b) => b.profit - a.profit)
    return {
      rs, stats, total, margin, prevTotal, prevMargin, prevCount: prev.length, count: rs.length, ticket: rs.length ? Math.round(total / rs.length) : 0,
      methods: byMethod(rs, salePayments), series: (range === 'hoy' ? byHour(rs) : byDay(rs, days)) as { label: string; total: number }[],
      top: topProducts(rs, saleItems, 5), low: lowStock(products, ids).slice(0, 8), fiado: fiadoByStore(customers, ids),
      perf, dead: stagnant(productPerformance(sir(sales, '30d', ids), saleItems, products.filter(p => ids.includes(p.store_id)))),
      diffs: closedShiftsWithDiff(shifts, ids).filter(s => s.counted_cash !== s.expected_cash).slice(0, 5),
    }
  }, [sales, saleItems, salePayments, products, customers, shifts, range, scope, stores.length])

  const exportCsv = () => {
    const rows: (string | number)[][] = [['Código', 'Producto', 'Unidades', 'Ventas', 'Costo', 'Utilidad', 'Margen %', 'Stock', 'Rotación'], ...d.perf.map(p => [p.sku, p.name, p.qty, p.revenue, p.cost, p.profit, p.marginPct, p.stock, p.rotation ?? ''])]
    const url = URL.createObjectURL(new Blob([toCsv(rows)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = `reporte-${range}-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(url)
  }

  const nameOf = (id: string) => stores.find(s => s.id === id)?.name ?? ''
  const many = stores.length > 1
  const allScope = scope === 'all'
  const when = range === 'hoy' ? 'ayer' : range === '7d' ? 'los 7 días anteriores' : 'los 30 días anteriores'
  const periodo = range === 'hoy' ? 'hoy' : range === '7d' ? 'en los últimos 7 días' : 'en los últimos 30 días'
  const lugar = allScope ? (many ? 'en todas tus bodegas' : '') : `en ${nameOf(scope)}`
  const totalDebt = d.fiado.reduce((a, f) => a + f.debt, 0)
  const bestTotal = Math.max(0, ...d.stats.map(x => x.total))
  const sortedStats = [...d.stats].sort((a, b) => b.total - a.total)

  const Delta = ({ now, before }: { now: number; before: number }) => {
    const p = pctChange(now, before)
    if (p == null) return <p className="text-[12px] text-muted mt-1">Sin datos de {when} para comparar</p>
    if (p === 0) return <p className="text-[12px] text-muted mt-1">Igual que {when}</p>
    return <p className={`text-[12px] font-bold mt-1 ${p > 0 ? 'text-ok' : 'text-crit'}`}>{p > 0 ? '▲ ' : '▼ '}{Math.abs(p)}% {p > 0 ? 'más' : 'menos'} que {when}</p>
  }
  const Big = ({ l, v, sub, tone, children }: { l: string; v: string; sub?: string; tone?: boolean; children?: React.ReactNode }) => (
    <div className={`bodega-card p-4 ${tone ? '!bg-midnight !border-midnight text-white' : ''}`}>
      <p className={`text-[13px] font-bold ${tone ? 'text-white/70' : 'text-muted'}`}>{l}</p>
      <p className="text-[28px] font-extrabold leading-tight">{v}</p>
      {sub && <p className={`text-[12px] ${tone ? 'text-white/70' : 'text-muted'}`}>{sub}</p>}
      <div className={tone ? 'text-white [&_p]:!text-white/80' : ''}>{children}</div>
    </div>
  )
  const chip = (on: boolean) => `shrink-0 min-h-[40px] px-4 rounded-full text-[14px] font-bold border ${on ? 'bg-midnight text-white border-midnight' : 'bg-white text-ink border-line'}`

  return (
    <div id="report" className="px-5 pt-3 pb-10 max-w-5xl mx-auto">
      <h1 className="text-[26px] font-extrabold">Análisis y reportes</h1>
      <p className="text-[14px] text-muted mb-3">Cómo va tu negocio, explicado simple.</p>

      <div className="no-print space-y-2 mb-4">
        <div className="flex bg-white border border-line rounded-full p-1 w-full sm:w-fit">
          {([['hoy', 'Hoy'], ['7d', '7 días'], ['30d', '30 días']] as const).map(([r, l]) => <button key={r} onClick={() => setRange(r)} className={`flex-1 sm:flex-none px-4 py-2 rounded-full text-[14px] font-bold ${range === r ? 'bg-electric text-white' : 'text-muted'}`}>{l}</button>)}
        </div>
        {many && (
          <div className="flex gap-2 overflow-x-auto -mx-5 px-5 pb-1" role="tablist" aria-label="Bodega">
            <button role="tab" aria-selected={allScope} onClick={() => setScope('all')} className={chip(allScope)}>Todas mis bodegas</button>
            {stores.map(s => <button key={s.id} role="tab" aria-selected={scope === s.id} onClick={() => setScope(s.id)} className={chip(scope === s.id)}>{s.name}</button>)}
          </div>
        )}
      </div>

      <p className="text-[15px] mb-3" data-testid="resumen-frase">
        {d.count
          ? <>Vendiste <b>{clp(d.total)}</b> {periodo}{lugar && ` ${lugar}`}, y de eso te quedaron <b className="text-electricDark">{clp(d.margin)}</b> de ganancia.</>
          : <>Todavía no hay ventas {periodo}{lugar && ` ${lugar}`}.</>}
      </p>

      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 mb-4">
        <div className="col-span-2 md:col-span-1"><Big l="Vendiste" v={clp(d.total)} tone><Delta now={d.total} before={d.prevTotal} /></Big></div>
        <Big l="Ganaste" v={clp(d.margin)} sub="Lo que queda sin contar lo que costó la mercadería"><Delta now={d.margin} before={d.prevMargin} /></Big>
        <Big l="Ventas hechas" v={String(d.count)} sub={d.count ? `Promedio ${clp(d.ticket)} por venta` : undefined}><Delta now={d.count} before={d.prevCount} /></Big>
      </div>

      {allScope && many && (
        <section className="mb-4" aria-label="Cada bodega">
          <h2 className="text-[16px] font-extrabold mb-1">Cada bodega</h2>
          <p className="text-[13px] text-muted mb-2">Toca una bodega para ver solo esa.</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {sortedStats.map(s => {
              const first = s.total === bestTotal && bestTotal > 0
              return (
                <button key={s.storeId} onClick={() => setScope(s.storeId)} className={`text-left rounded-2xl border-2 p-4 bg-white ${first ? 'border-electric' : 'border-line'}`}>
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[17px] font-extrabold truncate">{nameOf(s.storeId)}</p>
                    {first && <span className="shrink-0 bg-electric text-white text-[12px] font-extrabold px-3 py-1 rounded-full">Vendió más</span>}
                  </div>
                  <div className="grid grid-cols-2 gap-3 mt-2">
                    <div><p className="text-[12px] font-semibold text-muted">Vendió</p><p className="text-[22px] font-extrabold leading-tight">{clp(s.total)}</p></div>
                    <div><p className="text-[12px] font-semibold text-muted">Ganó</p><p className="text-[22px] font-extrabold leading-tight text-electricDark">{clp(s.margin)}</p></div>
                  </div>
                  <div className="h-2 rounded-full bg-canvas overflow-hidden mt-3"><div className="h-full rounded-full bg-electric" style={{ width: `${bestTotal ? (s.total / bestTotal) * 100 : 0}%` }} /></div>
                  <p className="text-[12px] text-muted mt-1.5">{s.count} {s.count === 1 ? 'venta' : 'ventas'}</p>
                </button>
              )
            })}
          </div>
        </section>
      )}

      <div className="grid md:grid-cols-2 gap-3">
        <Card title="Qué revisar">
          <div className="space-y-2">
            <Alerta icon="alert" tone={d.low.length ? 'crit' : 'ok'} text={d.low.length ? `${d.low.length} ${d.low.length === 1 ? 'producto se está acabando' : 'productos se están acabando'}` : 'Todo con stock suficiente'} onClick={d.low.length && go ? () => go('inventario') : undefined} action="Ver inventario" />
            <Alerta icon="fiado" tone={totalDebt > 0 ? 'warn' : 'ok'} text={totalDebt > 0 ? `Te deben ${clp(totalDebt)} en fiados` : 'Nadie te debe fiado'} onClick={totalDebt > 0 && go ? () => go('clientes') : undefined} action="Ver quién debe" />
            <Alerta icon="cash" tone={d.diffs.length ? 'warn' : 'ok'} text={d.diffs.length ? `${d.diffs.length} ${d.diffs.length === 1 ? 'cierre de caja no cuadró' : 'cierres de caja no cuadraron'}` : 'Las cajas cuadran'} onClick={d.diffs.length ? () => setMore(true) : undefined} action="Ver detalle" />
          </div>
        </Card>

        <Card title={range === 'hoy' ? 'Cuándo vendes más (por hora)' : 'Cuánto vendes cada día'}>
          <ResponsiveContainer width="100%" height={190}>
            {range === 'hoy' ? (
              <BarChart data={d.series}><CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={1} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Bar dataKey="total" fill={GREEN} radius={[6, 6, 0, 0]} /></BarChart>
            ) : (
              <LineChart data={d.series}><CartesianGrid vertical={false} stroke="#E2E8F0" /><XAxis dataKey="label" tick={{ fontSize: 11 }} interval={range === '30d' ? 4 : 0} /><YAxis tickFormatter={fmtK} tick={{ fontSize: 11 }} width={34} /><Tooltip formatter={(v) => clp(Number(v))} /><Line type="monotone" dataKey="total" stroke={GREEN} strokeWidth={3} dot={false} /></LineChart>
            )}
          </ResponsiveContainer>
        </Card>

        <Card title="Lo que más se vende">
          {d.top.length ? d.top.map((t, i) => <div key={t.name} className="flex justify-between gap-3 text-[14px] py-2 border-b border-canvas last:border-0"><span className="min-w-0"><b>{i + 1}.</b> {t.name}</span><span className="text-right shrink-0"><b className="text-electricDark">{qtyLabel(t.qty)} vendidos</b><span className="block text-[12px] text-muted">{clp(t.total)}</span></span></div>) : <Empty />}
        </Card>

        <Card title="Cómo te pagan">
          <div className="space-y-2.5">
            {(Object.entries(d.methods) as [string, number][]).map(([k, v]) => (
              <div key={k} className="text-[14px]">
                <div className="flex justify-between mb-1"><span className="font-semibold first-letter:uppercase">{k === 'fiado' ? 'Fiado (queda debiendo)' : k}</span><b>{clp(v)}</b></div>
                <div className="h-2.5 rounded-full bg-canvas overflow-hidden"><div className={`h-full rounded-full ${k === 'fiado' ? 'bg-crit' : 'bg-electric'}`} style={{ width: `${d.total ? (v / d.total) * 100 : 0}%` }} /></div>
              </div>
            ))}
          </div>
        </Card>

        {d.low.length > 0 && (
          <Card title="Se está acabando" wide>
            <div className="grid sm:grid-cols-2 gap-x-6">
              {d.low.map(p => <div key={p.id} className="flex justify-between gap-3 text-[14px] py-1.5 border-b border-canvas"><span className="min-w-0">{p.name}{allScope && many && <span className="text-muted"> · {nameOf(p.store_id)}</span>}</span><b className="shrink-0 text-crit">{p.stock <= 0 ? 'Sin stock' : `${qtyLabel(p.stock)} ${p.unit}`}</b></div>)}
            </div>
          </Card>
        )}
      </div>

      <button onClick={() => setMore(m => !m)} aria-expanded={more} className="no-print btn-ghost w-full mt-4 !min-h-[48px] text-[14px]">
        <Icon name={more ? 'up' : 'chevron'} className="w-4 h-4" />{more ? 'Ocultar detalle' : 'Ver más detalle (rentabilidad, productos sin movimiento, cajas)'}
      </button>
      <div className={`grid md:grid-cols-2 gap-3 mt-3 ${more ? '' : 'hidden print:grid'}`}>
        <Card title="Cuánto gana cada producto" wide>
          {d.perf.length ? (
            <div className="overflow-x-auto"><table className="w-full text-[12px]"><thead><tr className="text-left text-muted"><th className="py-1 pr-2">Producto</th><th className="text-right px-2">Vendidos</th><th className="text-right px-2">Ventas</th><th className="text-right px-2">Ganancia</th><th className="text-right px-2">Margen</th><th className="text-right pl-2">Rotación</th></tr></thead>
              <tbody>{d.perf.slice(0, 12).map(p => <tr key={p.id} className="border-t border-canvas"><td className="py-1.5 pr-2 font-semibold">{p.name}</td><td className="text-right px-2">{qtyLabel(p.qty)}</td><td className="text-right px-2">{clp(p.revenue)}</td><td className="text-right px-2 font-bold">{clp(p.profit)}</td><td className={`text-right px-2 font-bold ${p.marginPct < 15 ? 'text-crit' : ''}`}>{p.marginPct}%</td><td className="text-right pl-2">{p.rotation == null ? '—' : `${p.rotation}x`}</td></tr>)}</tbody></table></div>
          ) : <Empty />}
          <p className="text-[12px] text-muted mt-2">Margen: de cada $100 que vendes, cuánto te queda. Rotación: cuántas veces vendiste lo que hay hoy en stock.</p>
        </Card>

        <Card title="Productos sin movimiento (nada vendido en 30 días)" wide>
          {d.dead.length ? d.dead.slice(0, 8).map(p => <div key={p.id} className="flex justify-between gap-3 text-[13px] py-1.5 border-b border-canvas last:border-0"><span>{p.name}</span><span className="text-muted text-right">{qtyLabel(p.stock)} en stock · {clp(Math.round(p.stock * (products.find(x => x.id === p.id)?.cost ?? 0)))} parados</span></div>) : <Empty text="Todo el stock se está moviendo" />}
        </Card>

        <Card title="Cajas que no cuadraron" wide>
          {d.diffs.length ? d.diffs.map(s => { const diff = (s.counted_cash ?? 0) - (s.expected_cash ?? 0); return <div key={s.id} className="flex justify-between text-[13px] py-1.5 border-b border-canvas last:border-0"><span>{relTime(s.closed_at!)}{many && ` · ${nameOf(s.store_id)}`}</span><b className={diff < 0 ? 'text-crit' : 'text-electricDark'}>{diff < 0 ? 'Faltó ' : 'Sobró '}{clp(Math.abs(diff))}</b></div> }) : <Empty text="Sin diferencias recientes" />}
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
  <section className={`bodega-card p-4 ${wide ? 'md:col-span-2' : ''}`}><h2 className="text-[15px] font-extrabold mb-2.5">{title}</h2>{children}</section>
)
const Empty = ({ text = 'Sin datos en este período' }: { text?: string }) => <p className="text-[13px] text-muted">{text}</p>
const Alerta = ({ icon, tone, text, onClick, action }: { icon: string; tone: 'ok' | 'warn' | 'crit'; text: string; onClick?: () => void; action: string }) => {
  const cls = tone === 'crit' ? 'bg-critSoft text-crit' : tone === 'warn' ? 'bg-warn/15 text-[#92400E]' : 'bg-canvas text-muted'
  const inner = <><span className={`w-9 h-9 rounded-full grid place-items-center shrink-0 ${cls}`}><Icon name={tone === 'ok' ? 'check' : icon} className="w-[18px] h-[18px]" /></span><span className="flex-1 text-[14px] font-semibold text-left">{text}</span>{onClick && <span className="text-[12px] font-bold text-electricDark shrink-0">{action}</span>}</>
  return onClick ? <button onClick={onClick} className="flex items-center gap-3 w-full min-h-[48px] text-left">{inner}</button> : <div className="flex items-center gap-3 min-h-[48px]">{inner}</div>
}
void CORAL
