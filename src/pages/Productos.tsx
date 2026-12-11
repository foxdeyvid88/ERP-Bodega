import { useState } from 'react'
import { useApp, selectStaff, selectStore } from '../state/store'
import { Field, Icon, ProductArt, Sheet, toast } from '../ui/kit'
import { clp, qtyLabel, relTime } from '../lib/format'
import { guessIcon } from '../lib/icons'
import type { Product } from '../lib/types'

export default function Productos() {
  const store = useApp(selectStore)!
  const staff = useApp(selectStaff)!
  const all = useApp(s => s.products)
  const [q, setQ] = useState(''); const [filter, setFilter] = useState<'Todos' | 'Queda poco' | 'Sin stock'>('Todos')
  const [edit, setEdit] = useState<Partial<Product> | null>(null)
  const [restock, setRestock] = useState<Product | null>(null)
  const boss = staff.role !== 'cashier'

  const list = all.filter(p => p.store_id === store.id && p.active).filter(p => {
    const t = q.trim().toLowerCase()
    if (t && !(p.name.toLowerCase().includes(t) || p.barcode.includes(t))) return false
    if (filter === 'Queda poco') return p.stock > 0 && p.stock <= p.min_stock
    if (filter === 'Sin stock') return p.stock <= 0
    return true
  }).sort((a, b) => a.name.localeCompare(b.name))

  return (
    <div className="px-5 pt-3 pb-8 max-w-4xl mx-auto">
      <div className="flex items-center justify-between mb-3">
        <h1 className="text-[28px] font-extrabold">Productos</h1>
        {boss && <button className="btn-primary !min-h-[44px]" onClick={() => setEdit({ unit: 'unid.', min_stock: 5 })}><Icon name="plus" className="w-4 h-4" />Nuevo</button>}
      </div>
      <div className="relative flex items-center mb-3">
        <span className="absolute left-3.5 text-bodega-muted"><Icon name="search" /></span>
        <input className="w-full min-h-[48px] bg-white rounded-2xl pl-10 pr-4 text-[14px] font-medium border border-bodega-border focus:outline-none focus:border-bodega-green" placeholder="Buscar por nombre o código" value={q} onChange={e => setQ(e.target.value)} />
      </div>
      <div className="flex gap-2 mb-3">
        {(['Todos', 'Queda poco', 'Sin stock'] as const).map(f => <button key={f} onClick={() => setFilter(f)} className={`pressable px-3.5 py-2 rounded-full text-[13px] font-bold ${filter === f ? 'bg-bodega-green text-white' : 'bg-white border border-bodega-border text-bodega-muted'}`}>{f}</button>)}
      </div>
      <div className="grid md:grid-cols-2 gap-3">
        {list.map(p => {
          const low = p.stock > 0 && p.stock <= p.min_stock, out = p.stock <= 0
          return (
            <div key={p.id} className="bodega-card p-3.5 flex items-center gap-3">
              <ProductArt icon={p.icon} className="w-12 h-12 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="font-bold text-[15px] truncate">{p.name}</p>
                <p className="text-[13px] font-semibold text-bodega-muted">{clp(p.price)}{boss && p.cost ? ` · costo ${clp(p.cost)}` : ''}</p>
                <p className={`text-[13px] font-extrabold ${out ? 'text-[#C83E21]' : low ? 'text-bodega-coral' : 'text-bodega-greenDark'}`}>{out ? 'Sin stock' : `${qtyLabel(p.stock)} ${p.unit}`}{low ? ' · queda poco' : ''}</p>
              </div>
              <div className="flex flex-col gap-1.5 shrink-0">
                <button className="btn-soft !min-h-[36px] !px-3 text-[12px]" onClick={() => setRestock(p)}><Icon name="boxplus" className="w-4 h-4" />Ingreso</button>
                {boss && <button className="btn-ghost !min-h-[36px] !px-3 text-[12px]" onClick={() => setEdit(p)}><Icon name="edit" className="w-4 h-4" />Editar</button>}
              </div>
            </div>
          )
        })}
        {!list.length && <div className="bodega-card p-6 text-center text-bodega-muted font-semibold md:col-span-2">No hay productos con ese filtro.</div>}
      </div>
      {edit && <EditSheet init={edit} onClose={() => setEdit(null)} />}
      {restock && <RestockSheet p={restock} onClose={() => setRestock(null)} />}
    </div>
  )
}

function EditSheet({ init, onClose }: { init: Partial<Product>; onClose: () => void }) {
  const act = useApp.getState()
  const [f, setF] = useState({
    name: init.name ?? '', price: String(init.price ?? ''), cost: String(init.cost ?? ''), barcode: init.barcode ?? '',
    unit: init.unit ?? 'unid.', stock: String(init.stock ?? 0), min: String(init.min_stock ?? 5),
  })
  const isNew = !init.id
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value })
  const num = (s: string) => parseFloat(s.replace(',', '.')) || 0
  const save = () => {
    if (!f.name.trim()) return toast('Escribe el nombre del producto', 'coral')
    if (num(f.price) <= 0) return toast('Pon un precio mayor a 0', 'coral')
    act.saveProduct({
      id: init.id, name: f.name.trim(), price: Math.round(num(f.price)), cost: Math.round(num(f.cost)), barcode: f.barcode.trim(), unit: f.unit,
      min_stock: num(f.min), icon: init.icon && !isNew ? init.icon : guessIcon(f.name), ...(isNew ? { stock: num(f.stock) } : {}),
    })
    toast(isNew ? 'Producto creado' : 'Cambios guardados'); onClose()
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
          <Field label="Unidad"><select className="inp" value={f.unit} onChange={set('unit')}><option>unid.</option><option>kg</option><option>litro</option><option>pack</option></select></Field>
          <Field label="Avisar si queda menos de"><input className="inp" inputMode="decimal" value={f.min} onChange={set('min')} /></Field>
        </div>
        {isNew && <Field label="Stock inicial"><input className="inp" inputMode="decimal" value={f.stock} onChange={set('stock')} /></Field>}
        <Field label="Código de barras (opcional)"><input className="inp" inputMode="numeric" value={f.barcode} onChange={set('barcode')} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Guardar</button></div>
      {!isNew && <button className="btn-coral w-full mt-2.5" onClick={() => { if (confirm('¿Eliminar este producto? El historial de ventas se mantiene.')) { act.archiveProduct(init.id!); toast('Producto eliminado', 'coral'); onClose() } }}><Icon name="trash" className="w-4 h-4" />Eliminar</button>}
    </Sheet>
  )
}

function RestockSheet({ p, onClose }: { p: Product; onClose: () => void }) {
  const [qty, setQty] = useState('12'); const [cost, setCost] = useState(String(p.cost || '')); const [note, setNote] = useState('')
  const save = () => {
    const q = parseFloat(qty.replace(',', '.'))
    if (!q || q <= 0) return toast('Ingresa una cantidad válida', 'coral')
    useApp.getState().restock(p.id, q, parseInt(cost || '0', 10) || null, note.trim())
    toast(`+${qtyLabel(q)} ${p.unit} en ${p.name}`); onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <p className="flex items-center gap-2 text-bodega-green text-[12px] font-extrabold uppercase tracking-wider mb-1"><Icon name="boxplus" className="w-4 h-4" />Ingreso de mercadería</p>
      <h3 className="text-[20px] font-extrabold">{p.name}</h3>
      <p className="text-[13px] text-bodega-muted mb-4">Stock actual: <strong>{qtyLabel(p.stock)} {p.unit}</strong></p>
      <div className="space-y-3 mb-5">
        <div className="grid grid-cols-2 gap-2.5">
          <Field label="Cantidad que llegó"><input className="inp !text-[18px] !font-extrabold" inputMode="decimal" value={qty} onChange={e => setQty(e.target.value)} /></Field>
          <Field label="Costo unit. (opcional)"><input className="inp" inputMode="numeric" value={cost} onChange={e => setCost(e.target.value)} /></Field>
        </div>
        <Field label="Proveedor o nota (opcional)"><input className="inp" value={note} onChange={e => setNote(e.target.value)} placeholder="Ej: Distribuidora Central" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Sumar al stock</button></div>
    </Sheet>
  )
}
void relTime
