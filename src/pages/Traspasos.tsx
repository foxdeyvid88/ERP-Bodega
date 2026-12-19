import { useMemo, useState } from 'react'
import { useApp, selectStaff, selectStore } from '../state/store'
import { Field, Icon, Sheet, SyntechLogo, toast } from '../ui/kit'
import { clp, qtyLabel, relTime } from '../lib/format'
import { buildKardex } from '../lib/kardex'
import { withPin } from '../ui/PinGate'
import { Scanner } from './Vender'
import Conteo from './Conteo'
import { REASON_LABEL, type Transfer } from '../lib/types'

type Tab = 'movimientos' | 'mermas' | 'conteo' | 'traspasos'

/** Traspasos: historial inmutable de entradas y salidas (kardex), mermas y ajustes con motivo obligatorio, y traspasos entre bodegas con guía. */
export default function Traspasos() {
  const staff = useApp(selectStaff)!
  const boss = staff.role !== 'cashier'
  const [tab, setTab] = useState<Tab>('movimientos')
  const tabs: [Tab, string][] = [['movimientos', 'Historial'], ['mermas', boss ? 'Pérdidas y ajustes' : 'Pérdidas'], ...(boss ? [['conteo', 'Conteo físico'] as [Tab, string]] : []), ...(boss ? [['traspasos', 'Envíos entre bodegas'] as [Tab, string]] : [])]
  return (
    <div className="pb-10">
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
        {tabs.map(([id, l]) => <button key={id} onClick={() => setTab(id)} className={`pressable shrink-0 px-3.5 py-2 rounded-full text-[13px] font-bold ${tab === id ? 'bg-electric text-white' : 'bg-white border border-line text-muted'}`}>{l}</button>)}
      </div>
      {tab === 'movimientos' && <Movimientos />}
      {tab === 'mermas' && <Mermas boss={boss} />}
      {tab === 'conteo' && boss && <Conteo />}
      {tab === 'traspasos' && boss && <Envios />}
    </div>
  )
}

function Movimientos() {
  const store = useApp(selectStore)!
  const products = useApp(s => s.products), movs = useApp(s => s.stockMovs), sales = useApp(s => s.sales), items = useApp(s => s.saleItems)
  const [pid, setPid] = useState('')
  const mine = useMemo(() => products.filter(p => p.store_id === store.id && p.active).sort((a, b) => a.name.localeCompare(b.name)), [products, store.id])
  const prod = mine.find(p => p.id === pid)
  const rows = useMemo(() => {
    if (prod) return buildKardex(prod.id, prod.stock, movs, sales, items).slice(0, 80).map(r => ({ ...r, name: prod.name }))
    return movs.filter(m => m.store_id === store.id).slice(0, 60).map(m => ({ id: m.id, at: m.created_at, kind: m.reason as string, delta: m.delta, note: m.note, who: m.staff_name, ref: m.ref ?? null, balance: null as number | null, name: products.find(p => p.id === m.product_id)?.name ?? 'Producto' }))
  }, [prod, movs, sales, items, products, store.id])
  return (
    <>
      <Field label="Ver el historial de un producto">
        <select className="inp" value={pid} onChange={e => setPid(e.target.value)}>
          <option value="">Todos los productos (lo más reciente)</option>
          {mine.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      </Field>
      <p className="text-[12px] text-muted font-medium my-2">Este historial no se puede editar ni borrar. Si algo estaba mal, se corrige anotando un movimiento nuevo.</p>
      <div className="space-y-2">
        {rows.map(r => (
          <div key={r.id} className="bodega-card p-3 flex items-center gap-3">
            <span className={`shrink-0 w-14 text-center font-extrabold text-[15px] ${r.delta > 0 ? 'text-electricDark' : 'text-crit'}`}>{r.delta > 0 ? '+' : ''}{qtyLabel(r.delta)}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[14px] truncate">{REASON_LABEL[r.kind as keyof typeof REASON_LABEL] ?? r.kind}{!prod ? ` · ${r.name}` : ''}</p>
              <p className="text-[12px] text-muted font-medium truncate">{[r.note, r.who, relTime(r.at)].filter(Boolean).join(' · ')}</p>
            </div>
            {r.balance != null && <span className="text-[12px] font-semibold text-muted shrink-0">saldo {qtyLabel(r.balance)}</span>}
          </div>
        ))}
        {!rows.length && <div className="bodega-card p-6 text-center text-muted font-semibold">Aún no hay movimientos.</div>}
      </div>
    </>
  )
}

function Mermas({ boss }: { boss: boolean }) {
  const store = useApp(selectStore)!
  const products = useApp(s => s.products)
  const [pid, setPid] = useState(''); const [qty, setQty] = useState('1'); const [reason, setReason] = useState<'merma' | 'ajuste'>('merma'); const [dir, setDir] = useState<-1 | 1>(-1); const [note, setNote] = useState('')
  const [q, setQ] = useState(''); const [scan, setScan] = useState(false)
  const mine = useMemo(() => products.filter(p => p.store_id === store.id && p.active), [products, store.id])
  const p = mine.find(x => x.id === pid)
  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    return t ? mine.filter(x => x.name.toLowerCase().includes(t) || x.barcode === t || x.sku?.toLowerCase() === t).slice(0, 5) : []
  }, [q, mine])
  const pick = (id: string) => { setPid(id); setQ(''); setQty('1') }
  const byCode = (code: string) => { const c = code.trim().toLowerCase(); const x = mine.find(y => (y.barcode && y.barcode === c) || (y.sku && y.sku.toLowerCase() === c)); if (x) pick(x.id); return !!x }
  const reasons = reason === 'merma' ? ['Vencido', 'Roto o dañado', 'Robo', 'Consumo propio', 'Devolución a proveedor'] : ['Error al anotar', 'Producto encontrado', 'Devolución de cliente', 'Regalo o muestra']
  const save = () => {
    const n = parseFloat(qty.replace(',', '.'))
    if (!p) return toast('Escanea o busca el producto', 'coral')
    if (!n || n <= 0) return toast('Indica la cantidad', 'coral')
    if (!note.trim()) return toast('Elige o escribe el motivo', 'coral')
    withPin(() => {
      const err = useApp.getState().adjustStock(p.id, (reason === 'merma' ? -1 : dir) * n, reason, note)
      if (err) return toast(err, 'coral')
      toast(reason === 'merma' ? 'Pérdida registrada' : 'Stock corregido'); setPid(''); setQty('1'); setNote('')
    }, { always: true })
  }
  return (
    <div className="bodega-card p-4 space-y-3">
      <p className="text-[13px] text-muted font-medium">{reason === 'merma' ? 'Anota aquí lo que se perdió para que el stock siga cuadrando.' : 'Si el conteo real no coincide con el sistema, corrígelo aquí.'} Escanea el producto o búscalo por nombre.</p>
      {boss && (
        <div className="grid grid-cols-2 gap-2">
          {(['merma', 'ajuste'] as const).map(r => <button key={r} onClick={() => { setReason(r); setNote('') }} className={`pressable py-2.5 rounded-xl text-[13px] font-bold ${reason === r ? 'bg-electric text-white' : 'bg-canvas text-muted'}`}>{r === 'merma' ? 'Se perdió producto' : 'Corregir el stock'}</button>)}
        </div>
      )}
      {!p ? (
        <div className="relative">
          <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" /></span>
          <input autoFocus value={q} onChange={e => { const v = e.target.value; if (/^\d{6,}$/.test(v.trim()) && byCode(v)) return; setQ(v) }}
            onKeyDown={e => { if (e.key === 'Enter' && matches.length === 1) pick(matches[0].id) }}
            placeholder="Escanea el código de barras o busca por nombre" className="w-full min-h-[52px] bg-white rounded-xl pl-11 pr-14 text-[15px] font-medium border border-line focus:outline-none focus:border-electric focus:ring-2 focus:ring-electric/20" />
          <button onClick={() => setScan(true)} aria-label="Escanear con la cámara" className="pressable absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-lg bg-electricSoft text-electric flex items-center justify-center"><Icon name="camera" /></button>
          {matches.length > 0 && (
            <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-line rounded-xl shadow-float overflow-hidden">
              {matches.map(x => <button key={x.id} onClick={() => pick(x.id)} className="w-full text-left px-4 py-2.5 text-[14px] font-semibold border-b border-canvas last:border-0 hover:bg-canvas flex justify-between gap-2"><span>{x.name}</span><span className="text-muted text-[12px] shrink-0">stock {qtyLabel(x.stock)}</span></button>)}
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border-2 border-electric bg-electricSoft/40 p-3 flex items-center justify-between gap-2">
          <div className="min-w-0"><p className="font-extrabold text-[15px] truncate">{p.name}</p><p className="text-[12px] text-muted font-medium">En el sistema hay {qtyLabel(p.stock)} {p.unit}</p></div>
          <button onClick={() => setPid('')} className="pressable shrink-0 text-[12px] font-bold text-electricDark px-3 py-2 rounded-lg bg-white border border-line">Cambiar</button>
        </div>
      )}
      {p && (
        <>
          <div className="grid grid-cols-2 gap-2.5">
            <Field label={reason === 'merma' ? 'Cuántos se perdieron' : 'Cantidad'}><input className="inp !text-[18px] !font-extrabold" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
            {reason === 'ajuste' && <Field label="¿Sumar o restar?"><select className="inp" value={dir} onChange={e => setDir(Number(e.target.value) as -1 | 1)}><option value={1}>Sumar al stock</option><option value={-1}>Restar del stock</option></select></Field>}
          </div>
          <div>
            <p className="lbl">Motivo</p>
            <div className="flex flex-wrap gap-2 mb-2">{reasons.map(r => <button key={r} onClick={() => setNote(r)} className={`pressable px-3 py-2 rounded-full text-[13px] font-bold ${note === r ? 'bg-electric text-white' : 'bg-white border border-line text-muted'}`}>{r}</button>)}</div>
            <input className="inp" value={note} onChange={e => setNote(e.target.value)} placeholder="O escribe otro motivo" />
          </div>
          <button className="btn-primary w-full" onClick={save}>Registrar</button>
        </>
      )}
      {scan && <Scanner onClose={() => setScan(false)} onCode={c => { if (byCode(c)) setScan(false); else toast(`El código ${c} no está en tus productos`, 'coral') }} />}
    </div>
  )
}

/* ───────── traspasos entre bodegas ───────── */
function Envios() {
  const stores = useApp(s => s.stores), transfers = useApp(s => s.transfers), deviceStore = useApp(s => s.deviceStoreId)
  const [make, setMake] = useState(false); const [guide, setGuide] = useState<Transfer | null>(null)
  const name = (id: string) => stores.find(s => s.id === id)?.name ?? '—'
  const tone: Record<Transfer['status'], string> = { enviado: 'bg-[#FEF3C7] text-[#92400E]', recibido: 'bg-[#DCFCE7] text-[#166534]', anulado: 'bg-canvas text-muted' }
  return (
    <>
      <div className="flex items-center justify-between mb-3">
        <p className="text-[13px] text-muted font-medium max-w-[60%]">Mueve mercadería entre tus bodegas con su guía de despacho.</p>
        <button className="btn-primary !min-h-[44px]" disabled={stores.length < 2} onClick={() => setMake(true)}><Icon name="truck" className="w-4 h-4" />Nuevo</button>
      </div>
      {stores.length < 2 && <p className="text-[12px] font-semibold text-crit mb-2">Necesitas al menos 2 bodegas (Administración → Mis bodegas).</p>}
      <div className="space-y-2">
        {transfers.map(t => (
          <button key={t.id} onClick={() => setGuide(t)} className="bodega-card p-3.5 w-full text-left pressable flex items-center gap-3">
            <span className="font-mono text-[12px] font-bold bg-canvas rounded-lg px-2 py-1.5">TR-{t.folio}</span>
            <div className="min-w-0 flex-1"><p className="font-bold text-[14px] truncate">{name(t.from_store)} → {name(t.to_store)}</p><p className="text-[12px] text-muted font-medium">{relTime(t.created_at)} · {t.created_by}</p></div>
            <span className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full capitalize ${tone[t.status]}`}>{t.status}</span>
          </button>
        ))}
        {!transfers.length && <div className="bodega-card p-6 text-center text-muted font-semibold">Aún no hay envíos entre bodegas.</div>}
      </div>
      {make && <NewTransfer from={deviceStore ?? stores[0].id} onClose={() => setMake(false)} onDone={t => { setMake(false); setGuide(t) }} />}
      {guide && <Guide t={transfers.find(x => x.id === guide.id) ?? guide} onClose={() => setGuide(null)} />}
    </>
  )
}

function NewTransfer({ from: f0, onClose, onDone }: { from: string; onClose: () => void; onDone: (t: Transfer) => void }) {
  const stores = useApp(s => s.stores), products = useApp(s => s.products)
  const [from, setFrom] = useState(f0); const [to, setTo] = useState(stores.find(s => s.id !== f0)?.id ?? ''); const [note, setNote] = useState('')
  const [qtys, setQtys] = useState<Record<string, string>>({})
  const mine = products.filter(p => p.store_id === from && p.active && p.stock > 0).sort((a, b) => a.name.localeCompare(b.name))
  const items = Object.entries(qtys).map(([productId, v]) => ({ productId, qty: parseFloat(v.replace(',', '.')) || 0 })).filter(i => i.qty > 0)
  const send = () => {
    const r = useApp.getState().createTransfer({ from, to, items, note: note.trim() })
    if ('error' in r) return toast(r.error, 'coral')
    toast(`Envío TR-${r.folio} enviado`); onDone(r)
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">Nuevo envío a otra bodega</h3>
      <div className="grid grid-cols-2 gap-2.5 mb-3">
        <Field label="Sale de"><select className="inp" value={from} onChange={e => { setFrom(e.target.value); setQtys({}); if (e.target.value === to) setTo(stores.find(s => s.id !== e.target.value)?.id ?? '') }}>{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Llega a"><select className="inp" value={to} onChange={e => setTo(e.target.value)}>{stores.filter(s => s.id !== from).map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      </div>
      <div className="max-h-[36dvh] overflow-y-auto no-scrollbar space-y-1.5 mb-3">
        {mine.map(p => (
          <div key={p.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-canvas">
            <div className="min-w-0 flex-1"><p className="text-[14px] font-semibold truncate">{p.name}</p><p className="text-[11px] text-muted font-medium">{p.sku} · hay {qtyLabel(p.stock)} {p.unit}</p></div>
            <input className="inp !w-20 !min-h-[40px] text-center" inputMode="decimal" placeholder="0" value={qtys[p.id] ?? ''} onChange={e => setQtys({ ...qtys, [p.id]: e.target.value })} />
          </div>
        ))}
        {!mine.length && <p className="text-center text-muted font-semibold py-4">Esta bodega no tiene stock.</p>}
      </div>
      <Field label="Nota (opcional)"><input className="inp" value={note} onChange={e => setNote(e.target.value)} /></Field>
      <div className="grid grid-cols-2 gap-2.5 mt-4"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={!items.length || !to} onClick={send}>Enviar {items.length || ''}</button></div>
    </Sheet>
  )
}

function Guide({ t, onClose }: { t: Transfer; onClose: () => void }) {
  const stores = useApp(s => s.stores), all = useApp(s => s.transferItems)
  const items = all.filter(i => i.transfer_id === t.id)
  const name = (id: string) => stores.find(s => s.id === id)?.name ?? '—'
  return (
    <Sheet open onClose={onClose}>
      <div id="receipt" className="mb-4">
        <div className="flex items-center justify-between mb-1"><SyntechLogo dark={false} className="text-[16px]" /><span className="font-mono text-[13px] font-bold">TR-{t.folio}</span></div>
        <h3 className="text-[18px] font-extrabold">Guía de despacho interna</h3>
        <p className="text-[11px] text-muted font-semibold mb-2">Documento interno, sin validez tributaria.</p>
        <p className="text-[13px] font-medium">De <strong>{name(t.from_store)}</strong> a <strong>{name(t.to_store)}</strong></p>
        <p className="text-[12px] text-muted font-medium mb-2">{new Date(t.created_at).toLocaleString('es-CL')} · {t.created_by}{t.note ? ` · ${t.note}` : ''}</p>
        <table className="w-full text-[13px]"><thead><tr className="text-left text-muted text-[11px]"><th className="py-1">Código</th><th>Producto</th><th className="text-right">Cant.</th><th className="text-right">Costo</th></tr></thead>
          <tbody>{items.map(i => <tr key={i.id} className="border-t border-line"><td className="py-1.5 font-mono text-[11px]">{i.sku ?? ''}</td><td>{i.name}</td><td className="text-right font-bold">{qtyLabel(i.qty)}</td><td className="text-right">{clp(i.cost * i.qty)}</td></tr>)}</tbody></table>
        <p className="text-right text-[13px] font-extrabold mt-2">Valor al costo: {clp(items.reduce((a, i) => a + i.cost * i.qty, 0))}</p>
        <p className="text-[12px] font-bold mt-2 capitalize">Estado: {t.status}{t.received_by ? ` · recibido por ${t.received_by}` : ''}</p>
      </div>
      <div className="grid grid-cols-2 gap-2.5 no-print">
        <button className="btn-ghost" onClick={() => window.print()}><Icon name="file" className="w-4 h-4" />Imprimir</button>
        <button className="btn-ghost" onClick={onClose}>Cerrar</button>
        {t.status === 'enviado' && <>
          <button className="btn-primary" onClick={() => { useApp.getState().receiveTransfer(t.id); toast('Recibido: stock sumado a la bodega destino'); onClose() }}>Marcar recibido</button>
          <button className="btn-coral" onClick={() => { if (confirm('¿Anular el envío? El stock vuelve a la bodega de origen.')) { useApp.getState().cancelTransfer(t.id); toast('Traspaso anulado', 'coral'); onClose() } }}>Anular</button>
        </>}
      </div>
    </Sheet>
  )
}
