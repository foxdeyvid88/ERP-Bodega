import { useMemo, useRef, useState } from 'react'
import { useApp, selectStore, selectStaff } from '../state/store'
import { Field, Icon, toast } from '../ui/kit'
import { withPin, unlockBoss } from '../ui/PinGate'
import { EditSheet } from './Productos'
import { Scanner } from './Vender'
import { clp, qtyUnit } from '../lib/format'

interface Line { productId: string; qty: string; cost: string; price: string; lot: string; expires: string }

/** Recepción de mercadería: se ingresan muchos productos de una factura o guía de una sola vez. Cada línea queda ligada al producto del catálogo. */
export default function Recepcion() {
  const store = useApp(selectStore)!
  const products = useApp(s => s.products).filter(p => p.store_id === store.id && p.active)
  const suppliers = useApp(s => s.suppliers).filter(s => s.active)
  const [doc, setDoc] = useState(''); const [supplier, setSupplier] = useState('')
  const [lines, setLines] = useState<Line[]>([]); const [q, setQ] = useState('')
  const input = useRef<HTMLInputElement>(null)
  const boss = useApp(selectStaff).role !== 'cashier'
  const [creating, setCreating] = useState(false); const [scan, setScan] = useState(false)

  const matches = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    return products.filter(p => p.name.toLowerCase().includes(t) || p.barcode === t || p.sku?.toLowerCase() === t).slice(0, 6)
  }, [q, products])

  const add = (productId: string) => {
    setLines(ls => ls.some(l => l.productId === productId)
      ? ls.map(l => l.productId === productId ? { ...l, qty: String((parseFloat(l.qty) || 0) + 1) } : l)
      : [{ productId, qty: '1', cost: String(products.find(p => p.id === productId)?.cost ?? ''), price: String(products.find(p => p.id === productId)?.price ?? ''), lot: '', expires: '' }, ...ls])
    setQ(''); input.current?.focus()
  }
  const upd = (id: string, k: keyof Line, v: string) => setLines(ls => ls.map(l => l.productId === id ? { ...l, [k]: v } : l))
  const total = lines.reduce((a, l) => a + (parseFloat(l.qty) || 0) * (parseInt(l.cost || '0', 10) || 0), 0)
  const valid = lines.filter(l => (parseFloat(l.qty.replace(',', '.')) || 0) > 0)

  const submit = () => {
    if (!valid.length) return toast('Agrega al menos un producto con cantidad', 'coral')
    withPin(() => {
      const note = `Recepción${doc.trim() ? ` · doc ${doc.trim()}` : ''}${supplier ? ` · ${suppliers.find(s => s.id === supplier)?.name ?? ''}` : ''}`
      for (const l of valid) {
        const act = useApp.getState()
        act.restock(l.productId, parseFloat(l.qty.replace(',', '.')), parseInt(l.cost || '0', 10) || null, note, l.lot.trim(), l.expires || null)
        // si el jefe cambió el precio de venta, se actualiza el producto (el costo ya quedó con el ingreso)
        const p = act.products.find(x => x.id === l.productId), np = parseInt(l.price || '0', 10)
        if (boss && p && np > 0 && np !== p.price) act.saveProduct({ id: p.id, name: p.name, price: np })
      }
      toast(`${valid.length} producto${valid.length > 1 ? 's' : ''} recibido${valid.length > 1 ? 's' : ''}`)
      setLines([]); setDoc('')
    }, { always: true, title: 'PIN para recibir la mercadería' })
  }

  return (
    <div className="px-5 pt-2 pb-10">
      <p className="text-[13px] text-muted font-medium mb-3">Anota lo que te llegó del proveedor: escanea o busca cada producto y pon cuántos llegaron. Al terminar, todo se suma al stock de {store.name}.</p>
      <div className="grid grid-cols-2 gap-2.5 mb-3">
        <Field label="N° de factura o guía (opcional)"><input className="inp" value={doc} onChange={e => setDoc(e.target.value)} placeholder="Ej: 48213" /></Field>
        <Field label="Proveedor (opcional)"><select className="inp" value={supplier} onChange={e => setSupplier(e.target.value)}><option value="">—</option>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      </div>
      <div className="relative mb-3">
        <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted"><Icon name="search" /></span>
        <input ref={input} autoFocus value={q} onChange={e => { const v = e.target.value; const exact = /^\d{6,}$/.test(v.trim()) ? products.find(p => p.barcode === v.trim()) : undefined; if (exact) add(exact.id); else setQ(v) }}
          onKeyDown={e => { if (e.key === 'Enter' && matches.length === 1) add(matches[0].id) }}
          placeholder="Escanear código de barras o buscar producto" className="w-full min-h-[52px] bg-white rounded-xl pl-11 pr-14 text-[15px] font-medium border border-line focus:outline-none focus:border-electric focus:ring-2 focus:ring-electric/20" />
        <button onClick={() => setScan(true)} aria-label="Escanear con la cámara" className="pressable absolute right-2 top-[6px] w-10 h-10 rounded-lg bg-electricSoft text-electric flex items-center justify-center"><Icon name="camera" /></button>
        {matches.length > 0 && (
          <div className="absolute z-10 left-0 right-0 mt-1 bg-white border border-line rounded-xl shadow-float overflow-hidden">
            {matches.map(p => <button key={p.id} onClick={() => add(p.id)} className="w-full text-left px-4 py-2.5 text-[14px] font-semibold border-b border-canvas last:border-0 hover:bg-canvas flex justify-between"><span>{p.name}</span><span className="text-muted text-[12px]">{p.barcode || 'sin código'}</span></button>)}
          </div>
        )}
      </div>
      {q.trim().length > 0 && matches.length === 0 && (
        <button onClick={() => (boss ? setCreating(true) : unlockBoss())} className="pressable w-full mb-3 min-h-[52px] rounded-2xl border-2 border-dashed border-electric text-electricDark font-bold text-[14px] flex items-center justify-center gap-2">
          <Icon name="plus" className="w-4 h-4" />Producto nuevo: «{q.trim()}»{!boss && <span className="text-[11px] font-semibold text-muted">(pide la clave del jefe)</span>}
        </button>
      )}
      {scan && <Scanner onClose={() => setScan(false)} onCode={c => { const x = products.find(y => y.barcode === c.trim()); if (x) add(x.id); else { setQ(c.trim()); setScan(false) } }} />}
      {creating && <EditSheet hideStock init={/^\d{6,}$/.test(q.trim()) ? { barcode: q.trim(), unit: 'unid.', min_stock: 5, stock: 0 } : { name: q.trim(), unit: 'unid.', min_stock: 5, stock: 0 }} onClose={() => setCreating(false)} onSaved={id => add(id)} />}

      <div className="space-y-2.5">
        {lines.map(l => {
          const p = products.find(x => x.id === l.productId)!
          return (
            <div key={l.productId} className="bodega-card p-3.5">
              <div className="flex justify-between gap-2 mb-2"><div className="min-w-0"><p className="font-bold text-[14px] truncate">{p.name}</p><p className="text-[11px] text-muted font-mono">{p.barcode || 'Sin código'} · stock {qtyUnit(p.stock, p.unit)}</p></div>
                <button aria-label="Quitar" onClick={() => setLines(ls => ls.filter(x => x.productId !== l.productId))} className="pressable w-8 h-8 shrink-0 rounded-lg bg-critSoft text-crit flex items-center justify-center"><Icon name="trash" className="w-4 h-4" /></button></div>
              <div className="grid grid-cols-2 gap-2">
                <Field label={p.unit === 'kg' ? 'Cuántos kilos llegaron' : 'Cuántos llegaron'}><input className="inp !text-[18px] !font-extrabold" inputMode="decimal" value={l.qty} onChange={e => upd(l.productId, 'qty', e.target.value)} /></Field>
                <Field label="Precio de compra (c/u)"><input className="inp" inputMode="numeric" value={l.cost} onChange={e => upd(l.productId, 'cost', e.target.value.replace(/\D/g, ''))} placeholder="Opcional" /></Field>
                {boss ? (
                  <div className="col-span-2">
                    <Field label="Precio de venta (lo que paga el cliente)"><input className="inp !text-[18px] !font-extrabold" inputMode="numeric" value={l.price} onChange={e => upd(l.productId, 'price', e.target.value.replace(/\D/g, ''))} /></Field>
                    <Margen price={parseInt(l.price || '0', 10)} cost={parseInt(l.cost || '0', 10)} old={p.price} />
                  </div>
                ) : <p className="col-span-2 text-[12px] text-muted font-medium">Se vende a {clp(p.price)}. Solo el jefe cambia los precios.</p>}
                <div className="col-span-2"><Field label="Fecha de vencimiento (solo si el producto vence)"><input className="inp" type="date" value={l.expires} onChange={e => upd(l.productId, 'expires', e.target.value)} /></Field></div>
              </div>
            </div>
          )
        })}
        {!lines.length && <div className="bodega-card p-6 text-center text-muted font-semibold">Escanea o busca el primer producto que llegó.</div>}
      </div>
      {lines.length > 0 && (
        <div className="sticky bottom-3 mt-4 bg-midnight text-white rounded-2xl p-3 flex items-center justify-between gap-3 shadow-float">
          <div className="pl-2"><p className="text-[12px] text-white/70 font-semibold">{valid.length} producto{valid.length === 1 ? '' : 's'}</p><p className="text-[18px] font-extrabold leading-tight">Total de la compra {clp(Math.round(total))}</p></div>
          <button className="btn-primary !min-h-[48px]" onClick={submit}>Sumar todo al stock</button>
        </div>
      )}
    </div>
  )
}

/** Cuánto se gana por unidad con el precio de venta puesto, y aviso si se vende bajo el costo o si el precio cambió. */
function Margen({ price, cost, old }: { price: number; cost: number; old: number }) {
  if (!price) return <p className="text-[12px] font-semibold text-crit mt-1">Pon un precio de venta.</p>
  const gan = price - cost
  return (
    <p className={`text-[12px] font-semibold mt-1 ${cost > 0 && gan < 0 ? 'text-crit' : 'text-muted'}`}>
      {cost > 0 ? (gan < 0 ? `Ojo: vendes bajo el costo (pierdes ${clp(-gan)} por unidad).` : `Ganas ${clp(gan)} por unidad (${Math.round((gan / price) * 100)}%).`) : 'Pon el precio de compra para ver cuánto ganas.'}
      {price !== old ? ` El precio de venta cambia de ${clp(old)} a ${clp(price)}.` : ''}
    </p>
  )
}
