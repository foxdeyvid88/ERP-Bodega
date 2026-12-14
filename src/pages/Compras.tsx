import { useMemo, useState } from 'react'
import { useApp, selectStore } from '../state/store'
import { Field, Icon, Sheet, toast } from '../ui/kit'
import { clp, qtyLabel } from '../lib/format'
import { daysUntil, suggestReorder } from '../lib/alerts'
import type { Purchase, Supplier } from '../lib/types'

type Tab = 'ordenes' | 'proveedores' | 'pagar'
const STATUS_TONE: Record<Purchase['status'], string> = {
  borrador: 'bg-canvas text-muted', enviada: 'bg-[#FEF3C7] text-[#92400E]', parcial: 'bg-[#DBEAFE] text-[#1E40AF]', recibida: 'bg-[#DCFCE7] text-[#166534]', anulada: 'bg-canvas text-muted',
}
const fmtDate = (iso: string) => new Date(iso.length === 10 ? iso + 'T00:00:00' : iso).toLocaleDateString('es-CL', { day: '2-digit', month: 'short' })

/** Compras y proveedores (solo jefe): órdenes de compra, recepción parcial o total directo a stock, proveedores y cuentas por pagar. */
export default function Compras() {
  const [tab, setTab] = useState<Tab>('ordenes')
  const payables = useApp(s => s.payables)
  const pending = payables.filter(p => !p.paid_at).length
  const tabs: [Tab, string][] = [['ordenes', 'Órdenes'], ['proveedores', 'Proveedores'], ['pagar', `Por pagar${pending ? ` (${pending})` : ''}`]]
  return (
    <div className="px-5 pt-3 pb-10 max-w-4xl mx-auto">
      <h1 className="text-[26px] font-extrabold mb-3">Compras y proveedores</h1>
      <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
        {tabs.map(([id, l]) => <button key={id} onClick={() => setTab(id)} className={`pressable shrink-0 px-3.5 py-2 rounded-full text-[13px] font-bold ${tab === id ? 'bg-electric text-white' : 'bg-white border border-line text-muted'}`}>{l}</button>)}
      </div>
      {tab === 'ordenes' && <Ordenes />}
      {tab === 'proveedores' && <Proveedores />}
      {tab === 'pagar' && <PorPagar />}
    </div>
  )
}

function Ordenes() {
  const store = useApp(selectStore)!
  const purchases = useApp(s => s.purchases), suppliers = useApp(s => s.suppliers)
  const [edit, setEdit] = useState<Purchase | 'new' | null>(null); const [recv, setRecv] = useState<Purchase | null>(null)
  const mine = purchases.filter(p => p.store_id === store.id)
  return (
    <>
      <div className="flex items-center justify-between mb-3">
        <p className="text-[13px] text-muted font-medium max-w-[60%]">Pide a tus proveedores y recibe la mercadería directo al stock.</p>
        <button className="btn-primary !min-h-[44px]" onClick={() => setEdit('new')} disabled={!suppliers.some(s => s.active)}><Icon name="plus" className="w-4 h-4" />Nueva</button>
      </div>
      {!suppliers.some(s => s.active) && <p className="text-[12px] font-semibold text-crit mb-2">Primero crea un proveedor en la pestaña Proveedores.</p>}
      <div className="space-y-2">
        {mine.map(p => (
          <div key={p.id} className="bodega-card p-3.5 flex items-center gap-3">
            <span className="font-mono text-[12px] font-bold bg-canvas rounded-lg px-2 py-1.5">OC-{p.folio}</span>
            <div className="min-w-0 flex-1">
              <p className="font-bold text-[14px] truncate">{suppliers.find(s => s.id === p.supplier_id)?.name ?? 'Proveedor'}</p>
              <p className="text-[12px] text-muted font-medium">{p.expected_on ? `Llega ${fmtDate(p.expected_on)}` : 'Sin fecha'}{p.note ? ` · ${p.note}` : ''}</p>
            </div>
            <span className={`text-[11px] font-extrabold px-2.5 py-1 rounded-full capitalize ${STATUS_TONE[p.status]}`}>{p.status}</span>
            <div className="flex flex-col gap-1">
              {p.status === 'borrador' && <button className="btn-ghost !min-h-[34px] !px-3 text-[12px]" onClick={() => setEdit(p)}>Editar</button>}
              {(p.status === 'enviada' || p.status === 'parcial') && <button className="btn-soft !min-h-[34px] !px-3 text-[12px]" onClick={() => setRecv(p)}>Recibir</button>}
            </div>
          </div>
        ))}
        {!mine.length && <div className="bodega-card p-6 text-center text-muted font-semibold">Aún no hay órdenes de compra.</div>}
      </div>
      {edit && <OrderSheet init={edit === 'new' ? null : edit} onClose={() => setEdit(null)} />}
      {recv && <ReceiveSheet po={recv} onClose={() => setRecv(null)} />}
    </>
  )
}

function OrderSheet({ init, onClose }: { init: Purchase | null; onClose: () => void }) {
  const store = useApp(selectStore)!
  const suppliers = useApp(s => s.suppliers).filter(s => s.active), products = useApp(s => s.products), allItems = useApp(s => s.purchaseItems), sales = useApp(s => s.sales), saleItems = useApp(s => s.saleItems)
  const [sup, setSup] = useState(init?.supplier_id ?? suppliers[0]?.id ?? ''); const [exp, setExp] = useState(init?.expected_on ?? ''); const [note, setNote] = useState(init?.note ?? '')
  const mine = useMemo(() => products.filter(p => p.store_id === store.id && p.active).sort((a, b) => a.name.localeCompare(b.name)), [products, store.id])
  const [rows, setRows] = useState<Record<string, { qty: string; cost: string }>>(() => {
    const r: Record<string, { qty: string; cost: string }> = {}
    if (init) for (const i of allItems.filter(x => x.purchase_id === init.id)) r[i.product_id] = { qty: String(i.qty_ordered), cost: String(i.unit_cost) }
    return r
  })
  const sold30 = useMemo(() => {
    const since = Date.now() - 30 * 86400000, ids = new Set(sales.filter(s => s.store_id === store.id && !s.voided && new Date(s.created_at).getTime() >= since).map(s => s.id))
    const m = new Map<string, number>()
    for (const i of saleItems) if (ids.has(i.sale_id) && i.product_id) m.set(i.product_id, (m.get(i.product_id) ?? 0) + i.qty)
    return m
  }, [sales, saleItems, store.id])
  const suggest = () => {
    const sg = suggestReorder(mine, sold30)
    if (!sg.length) return toast('Nada que reponer por ahora')
    const r = { ...rows }
    for (const s of sg) r[s.product.id] = { qty: String(s.qty), cost: String(s.product.cost || '') }
    setRows(r); toast(`${sg.length} producto${sg.length > 1 ? 's' : ''} sugerido${sg.length > 1 ? 's' : ''}`)
  }
  const lines = Object.entries(rows).map(([product_id, v]) => ({ product_id, qty: parseFloat(v.qty.replace(',', '.')) || 0, unit_cost: Math.round(parseFloat(v.cost.replace(',', '.')) || 0) })).filter(l => l.qty > 0)
  const total = lines.reduce((a, l) => a + l.qty * l.unit_cost, 0)
  const save = (send: boolean) => {
    if (!sup) return toast('Elige un proveedor', 'coral')
    if (!lines.length) return toast('Agrega al menos un producto', 'coral')
    const id = useApp.getState().savePurchase({ id: init?.id, store_id: store.id, supplier_id: sup, items: lines, expected_on: exp || null, note: note.trim(), send })
    toast(send ? 'Orden enviada al proveedor' : 'Borrador guardado'); void id; onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">{init ? `Orden OC-${init.folio}` : 'Nueva orden de compra'}</h3>
      <div className="grid grid-cols-2 gap-2.5 mb-3">
        <Field label="Proveedor"><select className="inp" value={sup} onChange={e => setSup(e.target.value)}>{suppliers.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
        <Field label="Llega el (opcional)"><input type="date" className="inp" value={exp} onChange={e => setExp(e.target.value)} /></Field>
      </div>
      <button className="btn-soft w-full !min-h-[42px] mb-2" onClick={suggest}><Icon name="trend" className="w-4 h-4" />Sugerir reposición automática</button>
      <div className="max-h-[34dvh] overflow-y-auto no-scrollbar space-y-1.5 mb-3">
        {mine.map(p => (
          <div key={p.id} className="flex items-center gap-2 px-3 py-2 rounded-xl bg-canvas">
            <div className="min-w-0 flex-1"><p className="text-[13px] font-semibold truncate">{p.name}</p><p className="text-[11px] text-muted font-medium">stock {qtyLabel(p.stock)} · mín. {qtyLabel(p.min_stock)}</p></div>
            <input className="inp !w-16 !min-h-[38px] text-center" inputMode="decimal" placeholder="Cant." value={rows[p.id]?.qty ?? ''} onChange={e => setRows({ ...rows, [p.id]: { qty: e.target.value, cost: rows[p.id]?.cost ?? String(p.cost || '') } })} />
            <input className="inp !w-20 !min-h-[38px] text-center" inputMode="numeric" placeholder="Costo" value={rows[p.id]?.cost ?? (p.cost ? String(p.cost) : '')} onChange={e => setRows({ ...rows, [p.id]: { qty: rows[p.id]?.qty ?? '', cost: e.target.value } })} />
          </div>
        ))}
      </div>
      <Field label="Nota (opcional)"><input className="inp" value={note} onChange={e => setNote(e.target.value)} /></Field>
      <p className="text-right text-[14px] font-extrabold mt-3">Total estimado: {clp(Math.round(total))}</p>
      <div className="grid grid-cols-3 gap-2 mt-3">
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-ghost" onClick={() => save(false)}>Borrador</button>
        <button className="btn-primary" onClick={() => save(true)}>Enviar</button>
      </div>
      {init && <button className="btn-coral w-full mt-2.5" onClick={() => { useApp.getState().cancelPurchase(init.id); toast('Orden anulada', 'coral'); onClose() }}>Anular orden</button>}
    </Sheet>
  )
}

function ReceiveSheet({ po, onClose }: { po: Purchase; onClose: () => void }) {
  const items = useApp(s => s.purchaseItems).filter(i => i.purchase_id === po.id), products = useApp(s => s.products), sup = useApp(s => s.suppliers).find(s => s.id === po.supplier_id)
  const [r, setR] = useState<Record<string, { qty: string; lot: string; exp: string }>>(() => Object.fromEntries(items.map(i => [i.id, { qty: String(Math.max(0, i.qty_ordered - i.qty_received)), lot: '', exp: '' }])))
  const lines = items.map(i => ({ item_id: i.id, qty: Math.min(parseFloat((r[i.id]?.qty ?? '0').replace(',', '.')) || 0, i.qty_ordered - i.qty_received), lot: r[i.id]?.lot.trim() ?? '', expires_on: r[i.id]?.exp || null })).filter(l => l.qty > 0)
  const total = lines.reduce((a, l) => a + l.qty * (items.find(i => i.id === l.item_id)?.unit_cost ?? 0), 0)
  const confirmRecv = () => {
    if (!lines.length) return toast('Indica lo que llegó', 'coral')
    useApp.getState().receivePurchase(po.id, lines)
    toast('Recepción registrada: stock actualizado'); onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold">Recibir OC-{po.folio}</h3>
      <p className="text-[13px] text-muted mb-3">{sup?.name}. Puedes recibir una parte ahora y el resto después.</p>
      <div className="max-h-[42dvh] overflow-y-auto no-scrollbar space-y-2 mb-3">
        {items.map(i => {
          const p = products.find(x => x.id === i.product_id), left = i.qty_ordered - i.qty_received
          return (
            <div key={i.id} className="rounded-xl bg-canvas p-3">
              <p className="text-[14px] font-bold">{p?.name ?? 'Producto'} <span className="text-muted font-semibold text-[12px]">· faltan {qtyLabel(left)} de {qtyLabel(i.qty_ordered)}</span></p>
              {left > 0 && (
                <div className="grid grid-cols-3 gap-2 mt-1.5">
                  <input className="inp !min-h-[40px]" inputMode="decimal" placeholder="Llegó" value={r[i.id]?.qty ?? ''} onChange={e => setR({ ...r, [i.id]: { ...r[i.id], qty: e.target.value } })} />
                  <input className="inp !min-h-[40px]" placeholder="Lote" value={r[i.id]?.lot ?? ''} onChange={e => setR({ ...r, [i.id]: { ...r[i.id], lot: e.target.value } })} />
                  <input type="date" className="inp !min-h-[40px] !px-2" aria-label="Vencimiento" value={r[i.id]?.exp ?? ''} onChange={e => setR({ ...r, [i.id]: { ...r[i.id], exp: e.target.value } })} />
                </div>
              )}
            </div>
          )
        })}
      </div>
      <p className="text-[12px] text-muted font-medium mb-1">Se creará una cuenta por pagar de <strong>{clp(Math.round(total))}</strong>{sup?.payment_days ? ` a ${sup.payment_days} días` : ' al contado'}.</p>
      <div className="grid grid-cols-2 gap-2.5 mt-3"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={confirmRecv}>Confirmar recepción</button></div>
    </Sheet>
  )
}

function Proveedores() {
  const suppliers = useApp(s => s.suppliers)
  const [edit, setEdit] = useState<Partial<Supplier> | null>(null)
  return (
    <>
      <div className="flex justify-end mb-3"><button className="btn-primary !min-h-[44px]" onClick={() => setEdit({ payment_days: 30 })}><Icon name="plus" className="w-4 h-4" />Proveedor</button></div>
      <div className="grid md:grid-cols-2 gap-3">
        {suppliers.filter(s => s.active).map(s => (
          <button key={s.id} className="bodega-card p-3.5 text-left pressable" onClick={() => setEdit(s)}>
            <p className="font-bold text-[15px]">{s.name}</p>
            <p className="text-[12px] text-muted font-medium">{[s.rut, s.phone, s.email].filter(Boolean).join(' · ') || 'Sin datos de contacto'}</p>
            <p className="text-[12px] font-bold text-electricDark mt-1">{s.payment_days ? `Paga a ${s.payment_days} días` : 'Pago al contado'}</p>
          </button>
        ))}
        {!suppliers.some(s => s.active) && <div className="bodega-card p-6 text-center text-muted font-semibold md:col-span-2">Aún no tienes proveedores.</div>}
      </div>
      {edit && <SupplierSheet init={edit} onClose={() => setEdit(null)} />}
    </>
  )
}

function SupplierSheet({ init, onClose }: { init: Partial<Supplier>; onClose: () => void }) {
  const [f, setF] = useState({ name: init.name ?? '', rut: init.rut ?? '', phone: init.phone ?? '', email: init.email ?? '', days: String(init.payment_days ?? 30) })
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const save = (active = true) => {
    if (!f.name.trim()) return toast('Escribe el nombre', 'coral')
    useApp.getState().saveSupplier({ id: init.id, name: f.name.trim(), rut: f.rut.trim(), phone: f.phone.trim(), email: f.email.trim(), payment_days: Math.max(0, parseInt(f.days) || 0), active })
    toast(active ? 'Proveedor guardado' : 'Proveedor eliminado'); onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">{init.id ? 'Editar proveedor' : 'Nuevo proveedor'}</h3>
      <div className="space-y-3 mb-4">
        <Field label="Nombre"><input className="inp" value={f.name} onChange={set('name')} /></Field>
        <div className="grid grid-cols-2 gap-2.5"><Field label="RUT"><input className="inp" value={f.rut} onChange={set('rut')} /></Field><Field label="Teléfono"><input className="inp" inputMode="tel" value={f.phone} onChange={set('phone')} /></Field></div>
        <div className="grid grid-cols-2 gap-2.5"><Field label="Correo"><input className="inp" inputMode="email" value={f.email} onChange={set('email')} /></Field><Field label="Días de pago"><input className="inp" inputMode="numeric" value={f.days} onChange={set('days')} /></Field></div>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => save()}>Guardar</button></div>
      {init.id && <button className="btn-coral w-full mt-2.5" onClick={() => save(false)}>Eliminar proveedor</button>}
    </Sheet>
  )
}

function PorPagar() {
  const payables = useApp(s => s.payables), suppliers = useApp(s => s.suppliers), purchases = useApp(s => s.purchases)
  const [show, setShow] = useState(false)
  const open = payables.filter(p => !p.paid_at).sort((a, b) => (a.due_on < b.due_on ? -1 : 1))
  const paid = payables.filter(p => p.paid_at).sort((a, b) => (a.paid_at! < b.paid_at! ? 1 : -1)).slice(0, 15)
  const row = (p: typeof payables[number]) => {
    const d = daysUntil(p.due_on), po = purchases.find(x => x.id === p.purchase_id)
    return (
      <div key={p.id} className="bodega-card p-3.5 flex items-center gap-3">
        <div className="min-w-0 flex-1">
          <p className="font-bold text-[14px] truncate">{suppliers.find(s => s.id === p.supplier_id)?.name ?? 'Proveedor'}{po ? ` · OC-${po.folio}` : ''}</p>
          <p className={`text-[12px] font-semibold ${p.paid_at ? 'text-muted' : d < 0 ? 'text-crit' : 'text-muted'}`}>{p.paid_at ? `Pagado ${fmtDate(p.paid_at)} (${p.paid_method})` : d < 0 ? `Vencida hace ${-d} d` : d === 0 ? 'Vence hoy' : `Vence en ${d} d · ${fmtDate(p.due_on)}`}</p>
        </div>
        <span className="font-extrabold text-[15px]">{clp(p.amount)}</span>
        {!p.paid_at && <button className="btn-soft !min-h-[36px] !px-3 text-[12px]" onClick={() => { useApp.getState().payPayable(p.id, 'transferencia'); toast('Pago registrado') }}>Pagar</button>}
      </div>
    )
  }
  return (
    <>
      <div className="bodega-card !bg-midnight !border-midnight text-white p-4 mb-3"><p className="text-[12px] font-semibold text-white/70">Total por pagar</p><p className="text-[26px] font-extrabold font-display">{clp(open.reduce((a, p) => a + p.amount, 0))}</p></div>
      <div className="space-y-2">{open.map(row)}{!open.length && <div className="bodega-card p-6 text-center text-muted font-semibold">No debes nada a proveedores.</div>}</div>
      {paid.length > 0 && <button className="text-[13px] font-bold text-electricDark mt-4" onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Ver'} pagadas</button>}
      {show && <div className="space-y-2 mt-2">{paid.map(row)}</div>}
    </>
  )
}
