import { useMemo, useState } from 'react'
import { daysUntil } from '../lib/alerts'
import { withPin } from '../ui/PinGate'

import { useApp, selectStaff, selectStore } from '../state/store'
import { Field, Icon, Sheet, toast } from '../ui/kit'
import { clp, qtyLabel } from '../lib/format'
import { guessIcon } from '../lib/icons'
import type { Product } from '../lib/types'
import ImportarProductos from './ImportarProductos'

const autoSku = (name: string) => {
  const base = name.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase() || 'PRD'
  const n = useApp.getState().products.filter(p => (p.sku ?? '').startsWith(base + '-')).length + 1
  return `${base}-${String(n).padStart(3, '0')}`
}

export default function Productos() {
  const store = useApp(selectStore)!
  const staff = useApp(selectStaff)!
  const all = useApp(s => s.products), lots = useApp(s => s.lots)
  const nearest = useMemo(() => {
    const m = new Map<string, string>()
    for (const l of lots) if (l.qty_remaining > 0 && l.expires_on && (!m.has(l.product_id) || l.expires_on < m.get(l.product_id)!)) m.set(l.product_id, l.expires_on)
    return m
  }, [lots])
  const [q, setQ] = useState(''); const [filter, setFilter] = useState<'Todos' | 'Queda poco' | 'Sin stock'>('Todos')
  const [edit, setEdit] = useState<Partial<Product> | null>(null)
  const [restock, setRestock] = useState<Product | null>(null)
  const [labels, setLabels] = useState(false)
  const [importar, setImportar] = useState(false)
  const boss = staff.role !== 'cashier'

  const list = all.filter(p => p.store_id === store.id && p.active).filter(p => {
    const t = q.trim().toLowerCase()
    if (t && !(p.name.toLowerCase().includes(t) || p.barcode.includes(t) || (p.sku ?? '').toLowerCase().includes(t))) return false
    if (filter === 'Queda poco') return p.stock > 0 && p.stock <= p.min_stock
    if (filter === 'Sin stock') return p.stock <= 0
    return true
  }).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="px-5 pt-3 pb-8 max-w-4xl mx-auto">
      <div className="flex items-center justify-end mb-3">
        {boss && <div className="flex gap-2"><button className="btn-ghost !min-h-[44px]" onClick={() => setImportar(true)}><Icon name="boxplus" className="w-4 h-4" />Importar</button><button className="btn-ghost !min-h-[44px]" onClick={() => setLabels(true)}><Icon name="tag" className="w-4 h-4" />Etiquetas</button><button className="btn-primary !min-h-[44px]" onClick={() => setEdit({ unit: 'unid.', min_stock: 5 })}><Icon name="plus" className="w-4 h-4" />Nuevo</button></div>}
      </div>
      <div className="relative flex items-center mb-3">
        <span className="absolute left-3.5 text-muted"><Icon name="search" /></span>
        <input className="w-full min-h-[48px] bg-white rounded-2xl pl-10 pr-4 text-[14px] font-medium border border-line focus:outline-none focus:border-electric" placeholder="Buscar por nombre o código de barras" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <div className="flex gap-2 mb-3">
        {(['Todos', 'Queda poco', 'Sin stock'] as const).map(f => <button key={f} onClick={() => setFilter(f)} className={`pressable px-3.5 py-2 rounded-full text-[13px] font-bold ${filter === f ? 'bg-electric text-white' : 'bg-white border border-line text-muted'}`}>{f}</button>)}
      </div>
      {boss && all.filter(p => p.store_id === store.id && p.active).length === 0 && (
        <div className="bodega-card p-5 text-center mb-3">
          <p className="text-[16px] font-extrabold">Aún no tienes productos</p>
          <p className="text-[13px] text-muted font-medium mb-3">Si ya tienes tu lista en Excel, súbela y quedan todos cargados con su stock.</p>
          <button className="btn-primary" onClick={() => setImportar(true)}><Icon name="boxplus" className="w-4 h-4" />Cargar mis productos</button>
        </div>
      )}
      <div className="grid md:grid-cols-2 gap-3">
        {list.map(p => {
          const low = p.stock > 0 && p.stock <= p.min_stock, out = p.stock <= 0
          return (
            <div key={p.id} className="bodega-card p-3.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className="font-mono text-[11px] font-semibold text-muted truncate">{p.barcode || 'Sin código de barras'}</p>
                <p className="font-bold text-[15px] truncate">{p.name}</p>
                <p className="text-[13px] font-semibold text-muted">{clp(p.price)}{boss && p.cost ? ` · costo ${clp(p.cost)} · margen ${Math.round(((p.price - p.cost) / p.price) * 100)}%` : ''}</p>
                <p className={`text-[13px] font-extrabold ${out ? 'text-[#DC2626]' : low ? 'text-crit' : 'text-electricDark'}`}>{out ? 'Sin stock' : `${qtyLabel(p.stock)} ${p.unit}`}{low ? ' · queda poco' : ''}</p>
                {nearest.has(p.id) && (() => { const d = daysUntil(nearest.get(p.id)!); return d <= 14 ? <p className={`text-[12px] font-bold ${d < 0 ? 'text-[#DC2626]' : 'text-crit'}`}>{d < 0 ? 'Vencido' : d === 0 ? 'Vence hoy' : `Vence en ${d} d`}</p> : null })()}
              </div>
              <div className="flex flex-col gap-1.5 shrink-0">
                <button className="btn-soft !min-h-[36px] !px-3 text-[12px]" onClick={() => setRestock(p)}><Icon name="boxplus" className="w-4 h-4" />Sumar stock</button>
                {boss && <button className="btn-ghost !min-h-[36px] !px-3 text-[12px]" onClick={() => setEdit(p)}><Icon name="edit" className="w-4 h-4" />Editar</button>}
              </div>
            </div>
          )
        })}
        {!list.length && <div className="bodega-card p-6 text-center text-muted font-semibold md:col-span-2">No hay productos con ese filtro.</div>}
      </div>
      {importar && <ImportarProductos onClose={() => setImportar(false)} />}
      {labels && <LabelsSheet products={list} onClose={() => setLabels(false)} />}
      {edit && <EditSheet init={edit} onClose={() => setEdit(null)} />}
      {restock && <RestockSheet p={restock} onClose={() => setRestock(null)} />}
    </div>
  )
}

export function EditSheet({ init, onClose, onSaved, hideStock }: { init: Partial<Product>; onClose: () => void; onSaved?: (id: string) => void; hideStock?: boolean }) {
  const act = useApp.getState()
  const [f, setF] = useState({
    name: init.name ?? '', sku: init.sku ?? '', price: String(init.price ?? ''), cost: String(init.cost ?? ''), barcode: init.barcode ?? '',
    unit: init.unit ?? 'unid.', stock: String(init.stock ?? 0), min: String(init.min_stock ?? 5),
  })
  const isNew = !init.id
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const num = (s: string) => parseFloat(s.replace(',', '.')) || 0
  const save = () => {
    if (!f.name.trim()) return toast('Escribe el nombre del producto', 'coral')
    if (num(f.price) <= 0) return toast('Pon un precio mayor a 0', 'coral')
    if (num(f.cost) < 0) return toast('El costo no puede ser negativo', 'coral')
    if (num(f.stock) < 0 || num(f.min) < 0) return toast('El stock no puede ser negativo', 'coral')
    const code = f.barcode.trim()
    const dup = code ? useApp.getState().products.find(p => p.active && p.id !== init.id && p.store_id === (init.store_id ?? useApp.getState().deviceStoreId) && p.barcode === code) : undefined
    if (dup) return toast(`Ese código de barras ya lo tiene «${dup.name}»`, 'coral')
    const savedId = act.saveProduct({
      id: init.id, name: f.name.trim(), price: Math.round(num(f.price)), cost: Math.round(num(f.cost)), barcode: f.barcode.trim(), sku: f.sku.trim().toUpperCase() || autoSku(f.name), unit: f.unit,
      min_stock: num(f.min), icon: init.icon && !isNew ? init.icon : guessIcon(f.name), ...(isNew ? { stock: num(f.stock) } : {}),
    })
    toast(isNew ? 'Producto creado' : 'Cambios guardados'); onSaved?.(savedId); onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">{isNew ? 'Nuevo producto' : 'Editar producto'}</h3>
      <div className="space-y-3 mb-5">
        <Field label="Nombre"><input className="inp" value={f.name} onChange={set('name')} /></Field>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Precio venta (CLP)"><input className="inp" inputMode="numeric" value={f.price} onChange={set('price')} /></Field>
          <Field label="Costo (CLP)"><input className="inp" inputMode="numeric" value={f.cost} onChange={set('cost')} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Unidad"><select className="inp" value={f.unit} onChange={set('unit')}><option value="unid.">Por unidad</option><option value="kg">Por kilo (se vende por gramaje)</option><option value="litro">Por litro</option><option value="pack">Pack</option></select></Field>
          <Field label="Avisarme cuando queden menos de"><input className="inp" inputMode="decimal" value={f.min} onChange={set('min')} /></Field>
        </div>
        {isNew && !hideStock && <Field label="Stock inicial"><input className="inp" inputMode="decimal" value={f.stock} onChange={set('stock')} /></Field>}
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Código interno (opcional)"><input className="inp font-mono" value={f.sku} onChange={set('sku')} placeholder="Se crea solo" /></Field>
          <Field label="Código de barras"><input className="inp" inputMode="numeric" value={f.barcode} onChange={set('barcode')} /></Field>
        </div>
        {Number(f.price) > 0 && Number(f.cost) > 0 && <p className="text-[12px] font-semibold text-muted">Margen: {clp(Number(f.price) - Number(f.cost))} ({Math.round(((Number(f.price) - Number(f.cost)) / Number(f.price)) * 100)}%)</p>}
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Guardar</button></div>
      {!isNew && <button className="btn-coral w-full mt-2.5" onClick={() => { if (confirm('¿Eliminar este producto? El historial de ventas se mantiene.')) { act.archiveProduct(init.id!); toast('Producto eliminado', 'coral'); onClose() } }}><Icon name="trash" className="w-4 h-4" />Eliminar</button>}
    </Sheet>
  )
}

function RestockSheet({ p, onClose }: { p: Product; onClose: () => void }) {
  const [qty, setQty] = useState('12'); const [cost, setCost] = useState(String(p.cost || '')); const [note, setNote] = useState(''); const [lot, setLot] = useState(''); const [exp, setExp] = useState('')
  const save = () => {
    const q = parseFloat(qty.replace(',', '.'))
    if (!q || q <= 0) return toast('Ingresa una cantidad válida', 'coral')
    withPin(() => { useApp.getState().restock(p.id, q, parseInt(cost || '0', 10) || null, note.trim(), lot.trim(), exp || null); toast(`+${qtyLabel(q)} ${p.unit} en ${p.name}`); onClose() })
  }
  return (
    <Sheet open onClose={onClose}>
      <p className="flex items-center gap-2 text-electric text-[12px] font-extrabold uppercase tracking-wider mb-1"><Icon name="boxplus" className="w-4 h-4" />Llegó mercadería</p>
      <h3 className="text-[20px] font-extrabold">{p.name}</h3>
      <p className="text-[13px] text-muted mb-4">Stock actual: <strong>{qtyLabel(p.stock)} {p.unit}</strong></p>
      <div className="space-y-3 mb-5">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Cantidad que llegó"><input className="inp !text-[18px] !font-extrabold" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
          <Field label="Precio de compra (c/u)"><input className="inp" inputMode="numeric" value={cost} onChange={e => setCost(e.target.value)} /></Field>
        </div>
        <Field label="¿De quién? (opcional)"><input className="inp" value={note} onChange={e => setNote(e.target.value)} placeholder="Ej: Distribuidora Central" /></Field>
        <Field label="Fecha de vencimiento (solo si el producto vence)"><input type="date" className="inp" value={exp} onChange={e => setExp(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Sumar al stock</button></div>
    </Sheet>
  )
}

/** Etiquetas de precio: se eligen productos y se imprimen en hojas (Imprimir → guardar como PDF también sirve). */
function LabelsSheet({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const [sel, setSel] = useState<Set<string>>(new Set())
  const picked = products.filter(p => sel.has(p.id))
  const toggle = (id: string) => setSel(s => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n })
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Etiquetas de precio</h3>
      <p className="text-[13px] text-muted mb-3">Elige los productos a imprimir.</p>
      <div className="flex gap-2 mb-2"><button className="text-[12px] font-bold text-electricDark" onClick={() => setSel(new Set(products.map(p => p.id)))}>Todos</button><button className="text-[12px] font-bold text-muted" onClick={() => setSel(new Set())}>Ninguno</button></div>
      <div className="max-h-[40dvh] overflow-y-auto no-scrollbar space-y-1.5 mb-3">
        {products.map(p => (
          <label key={p.id} className="flex items-center gap-3 px-3 py-2.5 rounded-xl bg-canvas text-[14px] font-semibold"><input type="checkbox" checked={sel.has(p.id)} onChange={() => toggle(p.id)} className="w-4 h-4 accent-electric" /><span className="flex-1 truncate">{p.name}</span><span className="text-muted">{clp(p.price)}</span></label>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cerrar</button><button className="btn-primary" disabled={!picked.length} onClick={() => window.print()}>Imprimir {picked.length || ''}</button></div>
      <div id="labels" aria-hidden className="hidden print:grid grid-cols-3 gap-2 p-2">
        {picked.map(p => (
          <div key={p.id} className="border border-black rounded p-2 text-center break-inside-avoid">
            <p className="text-[11px] font-bold leading-tight">{p.name}</p>
            <p className="text-[26px] font-extrabold leading-none my-1">{clp(p.price)}</p>
            <p className="font-mono text-[9px]">{p.sku}{p.barcode ? ` · ${p.barcode}` : ''}{p.unit === 'kg' ? ' · por kg' : ''}</p>
          </div>
        ))}
      </div>
    </Sheet>
  )
}
