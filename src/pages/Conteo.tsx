import { useMemo, useState } from 'react'
import { useApp, selectStore } from '../state/store'
import { Icon, toast } from '../ui/kit'
import { clp, qtyLabel, qtyUnit } from '../lib/format'
import { withPin } from '../ui/PinGate'
import { Scanner } from './Vender'

/** Conteo físico: se escanean (o buscan) los productos, se anota lo que realmente hay y la app corrige la diferencia con el motivo «Conteo físico». */
export default function Conteo() {
  const store = useApp(selectStore)!
  const products = useApp(s => s.products)
  const [lines, setLines] = useState<{ id: string; counted: string }[]>([])
  const [q, setQ] = useState(''); const [scan, setScan] = useState(false)
  const mine = useMemo(() => products.filter(p => p.store_id === store.id && p.active), [products, store.id])
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? mine.filter(x => x.name.toLowerCase().includes(t) || x.barcode === t || x.sku?.toLowerCase() === t).slice(0, 5) : []
  }, [q, mine])
  const num = (s: string) => { const n = parseFloat(s.replace(',', '.')); return Number.isFinite(n) ? n : NaN }
  const r3 = (n: number) => Math.round(n * 1000) / 1000

  /** Escanear de nuevo el mismo producto suma 1 al contado (así se cuenta pistoleando unidad por unidad). */
  const add = (id: string, by = 1) => {
    setQ('')
    setLines(ls => {
      const ex = ls.find(l => l.id === id)
      if (!ex) { const p = mine.find(x => x.id === id); return [{ id, counted: p?.unit === 'kg' ? '' : String(by) }, ...ls] }
      return ls.map(l => l.id === id ? { ...l, counted: String(r3((num(l.counted) || 0) + by)) } : l)
    })
  }
  const byCode = (code: string) => { const c = code.trim().toLowerCase(); const x = mine.find(y => (y.barcode && y.barcode === c) || (y.sku && y.sku.toLowerCase() === c)); if (x) add(x.id); return !!x }

  const rows = lines.map(l => { const p = mine.find(x => x.id === l.id)!; const c = num(l.counted); return { ...l, p, c, diff: Number.isNaN(c) ? null : r3(c - p.stock) } })
  const changes = rows.filter(r => r.diff != null && r.diff !== 0)
  const pending = rows.filter(r => r.diff == null)
  const falta = changes.filter(r => r.diff! < 0).reduce((a, r) => a + -r.diff! * r.p.cost, 0)
  const sobra = changes.filter(r => r.diff! > 0).reduce((a, r) => a + r.diff! * r.p.cost, 0)

  const aplicar = () => {
    if (pending.length) return toast('Anota cuánto hay de cada producto de la lista, o quítalo', 'coral')
    if (!changes.length) { toast('El stock ya coincide con lo que contaste'); setLines([]); return }
    withPin(() => {
      let ok = 0
      for (const r of changes) { const err = useApp.getState().adjustStock(r.p.id, r.diff!, 'ajuste', 'Conteo físico'); if (err) toast(`${r.p.name}: ${err}`, 'coral'); else ok++ }
      toast(`Conteo aplicado: ${ok} ${ok === 1 ? 'producto corregido' : 'productos corregidos'}`)
      setLines([])
    }, { always: true })
  }

  return (
    <div className="bodega-card p-4 space-y-3">
      <div>
        <h2 className="text-[16px] font-extrabold">Conteo físico</h2>
        <p className="text-[13px] text-muted font-medium">Cuenta lo que hay en el estante y la app corrige el stock. Escanea cada producto: si lo escaneas otra vez, suma una unidad. Solo se corrigen los productos que agregues a la lista.</p>
      </div>
      <div className="relative">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" /></span>
        <input autoFocus value={q} onChange={e => { const v = e.target.value; if (/^\d{6,}$/.test(v.trim()) && byCode(v)) return; setQ(v) }}
          onKeyDown={e => { if (e.key === 'Enter') { if (byCode(q)) return; if (matches.length === 1) add(matches[0].id) } }}
          placeholder="Escanea el código de barras o busca por nombre" className="w-full min-h-[52px] bg-white rounded-xl pl-11 pr-14 text-[15px] font-medium border border-line focus:outline-none focus:border-electric focus:ring-2 focus:ring-electric/20" />
        <button onClick={() => setScan(true)} aria-label="Escanear con la cámara" className="pressable absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg bg-electricSoft text-electric flex items-center justify-center"><Icon name="camera" /></button>
        {matches.length > 0 && (
          <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-line rounded-xl shadow-float overflow-hidden">
            {matches.map(x => <button key={x.id} onClick={() => add(x.id)} className="w-full text-left px-4 py-2.5 text-[14px] font-semibold border-b border-canvas last:border-0 hover:bg-canvas flex justify-between gap-2"><span>{x.name}</span><span className="text-muted text-[12px] shrink-0">sistema: {qtyUnit(x.stock, x.unit)}</span></button>)}
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <p className="text-center text-[13px] text-muted font-semibold py-6">Escanea el primer producto para empezar a contar.</p>
      ) : (
        <>
          <div className="space-y-2">
            {rows.map(r => (
              <div key={r.id} className="rounded-xl border border-line p-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0"><p className="font-extrabold text-[14px] truncate">{r.p.name}</p><p className="text-[12px] text-muted font-medium">El sistema dice {qtyUnit(r.p.stock, r.p.unit)}</p></div>
                  <button aria-label={`Quitar ${r.p.name}`} onClick={() => setLines(ls => ls.filter(l => l.id !== r.id))} className="pressable w-8 h-8 rounded-lg bg-critSoft text-crit flex items-center justify-center shrink-0"><Icon name="close" className="w-4 h-4" /></button>
                </div>
                <div className="flex items-center gap-3 mt-2">
                  <div className="flex-1"><label className="lbl">{r.p.unit === 'kg' ? 'Hay (kg)' : 'Hay'}</label><input className="inp !min-h-[44px] !text-[18px] !font-extrabold" inputMode="decimal" value={r.counted} onChange={e => setLines(ls => ls.map(l => l.id === r.id ? { ...l, counted: e.target.value } : l))} placeholder="0" /></div>
                  <div className="w-28 text-right">
                    <p className="text-[11px] font-bold text-muted">Diferencia</p>
                    <p className={`text-[18px] font-extrabold ${r.diff == null ? 'text-muted' : r.diff === 0 ? 'text-muted' : r.diff < 0 ? 'text-crit' : 'text-electricDark'}`}>{r.diff == null ? '—' : r.diff === 0 ? 'Cuadra' : `${r.diff > 0 ? '+' : '−'}${qtyLabel(Math.abs(r.diff))}`}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="rounded-xl bg-canvas p-3 text-[13px] font-semibold space-y-0.5">
            <p>{changes.length} {changes.length === 1 ? 'producto' : 'productos'} con diferencia de {rows.length} contados</p>
            {falta > 0 && <p className="text-crit">Faltan {clp(Math.round(falta))} (a precio de costo)</p>}
            {sobra > 0 && <p className="text-electricDark">Sobran {clp(Math.round(sobra))} (a precio de costo)</p>}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className="btn-ghost" onClick={() => setLines([])}>Empezar de nuevo</button>
            <button className="btn-primary" onClick={aplicar}>Aplicar conteo</button>
          </div>
        </>
      )}
      {scan && <Scanner onClose={() => setScan(false)} onCode={c => { if (!byCode(c)) toast(`El código ${c} no está en tus productos`, 'coral') }} />}
    </div>
  )
}
