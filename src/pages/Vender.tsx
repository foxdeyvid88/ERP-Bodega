import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp, selectStore, selectStaff } from '../state/store'
import { Icon, ProductArt, Sheet, Field, toast } from '../ui/kit'
import { clp, folio, qtyLabel } from '../lib/format'
import type { Method, Product } from '../lib/types'

export default function Vender() {
  const screen = useApp(s => s.screen)
  if (screen === 'cobrar') return <Cobrar />
  if (screen === 'lista') return <Lista />
  return <Catalogo />
}

/* ───────── Catálogo ───────── */
function Catalogo() {
  const store = useApp(selectStore)!
  const staff = useApp(selectStaff)!
  const allProducts = useApp(s => s.products)
  const cart = useApp(s => s.cart)
  const shiftOpen = useApp(s => s.shifts.some(x => x.store_id === s.deviceStoreId && !x.closed_at))
  const [q, setQ] = useState('')
  const [cartOpen, setCartOpen] = useState(false)
  const [scan, setScan] = useState(false)
  const products = useMemo(() => allProducts.filter(p => p.store_id === store.id && p.active), [allProducts, store.id])

  const qt = q.trim().toLowerCase()
  const filtered = qt ? products.filter(p => p.name.toLowerCase().includes(qt) || p.barcode.includes(qt)) : products
  const lines = cart.map(l => ({ ...l, p: products.find(p => p.id === l.productId)! })).filter(l => l.p)
  const count = lines.reduce((a, l) => a + l.qty, 0)
  const total = lines.reduce((a, l) => a + l.qty * l.p.price, 0)
  const act = useApp.getState()

  const addByCode = (code: string): boolean => {
    const p = products.find(x => x.barcode && x.barcode === code.trim())
    if (!p) return false
    act.addToCart(p.id); toast(`${p.name} +1`); return true
  }
  const goCobrar = () => (count ? act.setScreen('cobrar') : toast('Agrega al menos un producto', 'coral'))

  return (
    <div className="md:flex md:h-full min-h-full">
      <div className="flex-1 min-w-0 px-5 pt-2 pb-40 md:pb-6 md:overflow-y-auto no-scrollbar">
        <h1 className="text-[28px] leading-tight font-extrabold mb-3">Hola, {staff.name.split(' ').slice(-1)[0]}</h1>
        {!shiftOpen && (
          <div className="mb-3 rounded-2xl bg-bodega-coralSoft text-bodega-coral px-4 py-3 text-[13px] font-bold">Falta abrir la caja para poder cobrar. Ve a la pestaña Caja.</div>
        )}
        <div className="relative flex items-center mb-4">
          <span className="absolute left-4 text-bodega-muted"><Icon name="search" /></span>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar producto o escanear código"
            onKeyDown={e => { if (e.key === 'Enter' && q.trim() && addByCode(q)) setQ('') }}
            className="w-full min-h-[54px] bg-white rounded-[20px] pl-11 pr-14 text-[15px] font-medium border border-bodega-border focus:outline-none focus:border-bodega-green" />
          <button onClick={() => setScan(true)} aria-label="Escanear código de barras" className="pressable absolute right-2 w-10 h-10 rounded-[14px] bg-bodega-greenSoft text-bodega-green flex items-center justify-center"><Icon name="camera" /></button>
        </div>
        {products.length === 0 && <div className="bodega-card p-6 text-center text-bodega-muted font-semibold">Aún no hay productos. Agrégalos en la pestaña Productos.</div>}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {filtered.map(p => <ProductCard key={p.id} p={p} qty={cart.find(c => c.productId === p.id)?.qty ?? 0} />)}
        </div>
      </div>

      {/* carrito fijo en escritorio */}
      <aside className="hidden md:flex w-80 shrink-0 flex-col border-l border-bodega-border bg-white p-4">
        <CartList />
        <button onClick={goCobrar} disabled={!count} className="btn-primary w-full mt-3">Cobrar {clp(total)} →</button>
      </aside>

      {/* barra inferior móvil */}
      <div className="md:hidden fixed left-4 right-4 bottom-[88px] z-20">
        <div className="w-full min-h-[60px] bg-bodega-green text-white rounded-[20px] p-1.5 flex items-center justify-between shadow-float gap-2">
          <button onClick={() => (count ? setCartOpen(true) : toast('Agrega un producto primero', 'coral'))} className="pressable flex-1 text-left px-3 py-1.5 rounded-[14px]">
            <p className="text-[14px] font-extrabold leading-tight">{count} {count === 1 ? 'producto' : 'productos'} · {clp(total)}</p>
            <p className="text-[11px] font-semibold text-white/85">Ver carrito ▲</p>
          </button>
          <button onClick={goCobrar} className="pressable shrink-0 min-h-[46px] px-4 rounded-[14px] bg-white text-bodega-greenDark text-[15px] font-extrabold">Cobrar →</button>
        </div>
      </div>

      <Sheet open={cartOpen && count > 0} onClose={() => setCartOpen(false)}>
        <div className="flex items-center justify-between mb-3">
          <div><h3 className="text-[20px] font-extrabold">Tu carrito ({count})</h3><p className="text-[13px] font-semibold text-bodega-muted">Total: {clp(total)}</p></div>
          <button onClick={() => { act.clearCart(); setCartOpen(false) }} className="btn-coral !min-h-[36px] !px-3 text-[12px]"><Icon name="trash" className="w-4 h-4" />Vaciar</button>
        </div>
        <CartList />
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <button className="btn-ghost" onClick={() => setCartOpen(false)}>Seguir vendiendo</button>
          <button className="btn-primary" onClick={() => { setCartOpen(false); goCobrar() }}>Cobrar →</button>
        </div>
      </Sheet>
      {scan && <Scanner onClose={() => setScan(false)} onCode={c => { if (!addByCode(c)) toast(`Código ${c} no está en tus productos`, 'coral') }} />}
    </div>
  )
}

function CartList() {
  const cart = useApp(s => s.cart)
  const products = useApp(s => s.products)
  const act = useApp.getState()
  const lines = cart.map(l => ({ ...l, p: products.find(p => p.id === l.productId)! })).filter(l => l.p)
  if (!lines.length) return <p className="text-center text-bodega-muted font-semibold py-8 text-[14px]">El carrito está vacío</p>
  return (
    <div className="flex-1 overflow-y-auto no-scrollbar space-y-2">
      {lines.map(({ p, qty }) => (
        <div key={p.id} className="bg-bodega-bg rounded-2xl p-3 flex items-center justify-between gap-2">
          <div className="min-w-0"><p className="font-bold text-[14px] truncate">{p.name}</p><p className="text-[13px] font-semibold text-bodega-muted">{clp(p.price * qty)}</p></div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button aria-label="Restar" onClick={() => act.setCartQty(p.id, qty - 1)} className="pressable w-8 h-8 rounded-xl bg-white border border-bodega-border font-extrabold">−</button>
            <span className="w-7 text-center font-extrabold text-[14px]">{qtyLabel(qty)}</span>
            <button aria-label="Sumar" onClick={() => act.setCartQty(p.id, qty + 1)} className="pressable w-8 h-8 rounded-xl bg-white border border-bodega-border font-extrabold">+</button>
            <button aria-label="Eliminar" onClick={() => act.setCartQty(p.id, 0)} className="pressable w-8 h-8 rounded-xl bg-bodega-coralSoft text-bodega-coral flex items-center justify-center ml-1"><Icon name="trash" className="w-4 h-4" /></button>
          </div>
        </div>
      ))}
    </div>
  )
}

function ProductCard({ p, qty }: { p: Product; qty: number }) {
  const act = useApp.getState()
  const low = p.stock > 0 && p.stock <= p.min_stock, out = p.stock <= 0
  return (
    <article className="bodega-card p-3 flex flex-col justify-between relative">
      {low && <span className="absolute top-2.5 left-2.5 bg-bodega-coralSoft text-bodega-coral text-[10px] font-extrabold px-2 py-0.5 rounded-full">Queda poco</span>}
      {out && <span className="absolute top-2.5 left-2.5 bg-[#FFE4DF] text-[#C83E21] text-[10px] font-extrabold px-2 py-0.5 rounded-full">Sin stock</span>}
      <div className="h-14 flex items-center justify-center mt-4 mb-1.5"><ProductArt icon={p.icon} /></div>
      <div>
        <h2 className="text-[14px] min-h-[36px] font-bold leading-snug">{p.name}</h2>
        <p className="text-[22px] leading-none font-extrabold mt-1.5">{clp(p.price)}</p>
        <p className="text-[11px] font-semibold text-bodega-muted mt-0.5 h-[14px]">{p.unit === 'kg' ? 'el kg' : ''}</p>
        <div className="mt-2 flex justify-end">
          {qty === 0 ? (
            <button onClick={() => act.addToCart(p.id)} aria-label={`Agregar ${p.name}`} className="pressable w-11 h-11 rounded-full bg-bodega-green text-white flex items-center justify-center shadow-sm"><Icon name="plus" stroke={2.6} /></button>
          ) : (
            <div className="w-full flex items-center justify-between bg-bodega-greenSoft border border-bodega-green/30 rounded-full p-1">
              <button onClick={() => act.setCartQty(p.id, qty - 1)} aria-label="Restar" className={`pressable w-9 h-9 rounded-full flex items-center justify-center font-extrabold ${qty === 1 ? 'bg-bodega-coralSoft text-bodega-coral' : 'bg-white'}`}>{qty === 1 ? <Icon name="trash" className="w-4 h-4" /> : '−'}</button>
              <span className="font-extrabold text-[15px] text-bodega-greenDark px-1">{qtyLabel(qty)}</span>
              <button onClick={() => act.addToCart(p.id)} aria-label="Sumar" className="pressable w-9 h-9 rounded-full bg-bodega-green text-white font-extrabold">+</button>
            </div>
          )}
        </div>
      </div>
    </article>
  )
}

/* ───────── Escáner de código de barras ───────── */
function Scanner({ onClose, onCode }: { onClose: () => void; onCode: (c: string) => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [manual, setManual] = useState('')
  const [msg, setMsg] = useState('Apunta la cámara al código de barras')
  const supported = typeof window !== 'undefined' && 'BarcodeDetector' in window

  useEffect(() => {
    if (!supported) { setMsg('Tu navegador no puede leer códigos con la cámara. Escríbelo abajo o usa un lector USB/Bluetooth.'); return }
    let stop = false, stream: MediaStream | undefined, last = '', lastAt = 0
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } })
        if (!video.current) return
        video.current.srcObject = stream; await video.current.play()
        const det = new (window as any).BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128'] })
        const tick = async () => {
          if (stop || !video.current) return
          try {
            const r = await det.detect(video.current)
            const v = r[0]?.rawValue as string | undefined
            if (v && (v !== last || Date.now() - lastAt > 2000)) { last = v; lastAt = Date.now(); onCode(v) }
          } catch { /* frame no listo */ }
          setTimeout(tick, 250)
        }
        void tick()
      } catch { setMsg('No pude abrir la cámara. Revisa el permiso o escribe el código.') }
    })()
    return () => { stop = true; stream?.getTracks().forEach(t => t.stop()) }
  }, [])

  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Escanear código</h3>
      <p className="text-[13px] text-bodega-muted mb-3">{msg}</p>
      {supported && <video ref={video} muted playsInline className="w-full aspect-video rounded-2xl bg-bodega-ink object-cover mb-3" />}
      <form onSubmit={e => { e.preventDefault(); if (manual.trim()) { onCode(manual.trim()); setManual('') } }} className="flex gap-2">
        <input className="inp" inputMode="numeric" placeholder="Código de barras" value={manual} onChange={e => setManual(e.target.value)} />
        <button className="btn-soft shrink-0">Agregar</button>
      </form>
      <button className="btn-primary w-full mt-3" onClick={onClose}>Listo</button>
    </Sheet>
  )
}

/* ───────── Cobrar ───────── */
function Cobrar() {
  const cart = useApp(s => s.cart)
  const products = useApp(s => s.products)
  const customers = useApp(s => s.customers)
  const store = useApp(selectStore)!
  const act = useApp.getState()
  const total = cart.reduce((a, l) => a + (products.find(p => p.id === l.productId)?.price ?? 0) * l.qty, 0)
  const count = cart.reduce((a, l) => a + l.qty, 0)
  const [method, setMethod] = useState<Method>('efectivo')
  const [received, setReceived] = useState(String(Math.ceil(total / 1000) * 1000 || 0))
  const [custId, setCustId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [nc, setNc] = useState({ name: '', phone: '' })
  const recv = parseInt(received || '0', 10)
  const change = recv - total
  const storeCustomers = customers.filter(c => c.store_id === store.id && c.active && c.name.toLowerCase().includes(search.toLowerCase()))
  const cust = customers.find(c => c.id === custId)

  useEffect(() => { if (!cart.length) act.setScreen('vender') }, [cart.length])

  const key = (k: string) => setReceived(v => (k === 'C' ? '' : k === 'del' ? v.slice(0, -1) : (v + k).replace(/^0+/, '').slice(0, 8)))
  const methods: { id: Method; label: string; icon: string }[] = [
    { id: 'efectivo', label: 'Efectivo', icon: 'cash' }, { id: 'tarjeta', label: 'Tarjeta', icon: 'card' },
    { id: 'transferencia', label: 'Transferencia', icon: 'transfer' }, { id: 'fiado', label: 'Fiado', icon: 'fiado' },
  ]
  const confirm = () => {
    if (method === 'efectivo' && change < 0) return toast('El monto recibido no alcanza', 'coral')
    const r = act.confirmSale({ method, cashReceived: method === 'efectivo' ? recv : null, customerId: custId })
    if ('error' in r) toast(r.error, 'coral')
  }
  const createClient = () => {
    if (!nc.name.trim()) return toast('Escribe el nombre del cliente', 'coral')
    const id = act.saveCustomer({ name: nc.name.trim(), phone: nc.phone.trim() })
    setCustId(id); setNewOpen(false); setNc({ name: '', phone: '' })
  }

  return (
    <div className="max-w-md mx-auto h-full flex flex-col">
      <div className="px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 flex items-center justify-between border-b border-[#F0ECE5]">
        <button onClick={() => act.setScreen('vender')} className="pressable min-h-[44px] px-3.5 rounded-2xl bg-white border border-bodega-border inline-flex items-center gap-1.5 text-[14px] font-extrabold shadow-sm"><Icon name="back" stroke={2.4} />Volver</button>
        <h1 className="text-[20px] font-extrabold">Cobrar</h1><div className="w-[88px]" />
      </div>
      <div className="flex-1 overflow-y-auto no-scrollbar px-5 pb-4 pt-2">
        <div className="text-center py-1.5">
          <p className="text-[13px] font-semibold text-bodega-muted">Total a pagar ({count} {count === 1 ? 'producto' : 'productos'})</p>
          <p className="text-[38px] leading-tight font-extrabold">{clp(total)}</p>
        </div>
        <div className="grid grid-cols-2 gap-2 mb-3">
          {methods.map(m => (
            <button key={m.id} onClick={() => setMethod(m.id)} className={`pressable min-h-[52px] rounded-2xl border-2 flex items-center justify-center gap-2 font-bold text-[14px] ${method === m.id ? 'border-bodega-green bg-bodega-greenSoft text-bodega-greenDark' : 'border-bodega-border bg-white'}`}><Icon name={m.icon} />{m.label}</button>
          ))}
        </div>

        {method === 'efectivo' && (
          <div className="bodega-card p-3.5">
            <div className="flex justify-between items-center mb-2"><span className="text-[13px] font-bold text-bodega-muted">¿Con cuánto paga?</span><span className="text-[20px] font-extrabold">{clp(recv)}</span></div>
            <div className="grid grid-cols-5 gap-1 mb-2.5">
              {[1000, 5000, 10000, 20000].map(v => <button key={v} onClick={() => setReceived(String(v))} className={`pressable py-2 rounded-xl text-[11px] font-extrabold ${recv === v ? 'bg-bodega-green text-white' : 'bg-bodega-bg'}`}>{clp(v)}</button>)}
              <button onClick={() => setReceived(String(total))} className={`pressable py-2 rounded-xl text-[11px] font-extrabold ${recv === total ? 'bg-bodega-green text-white' : 'bg-bodega-greenSoft text-bodega-greenDark'}`}>Exacto</button>
            </div>
            <div className={`rounded-xl px-3.5 py-2.5 mb-2.5 flex justify-between items-center ${change >= 0 ? 'bg-bodega-greenSoft text-bodega-green' : 'bg-bodega-coralSoft text-bodega-coral'}`}>
              <span className="font-bold text-[14px]">{change >= 0 ? 'Vuelto:' : 'Falta:'}</span><span className="font-extrabold text-[22px]">{clp(Math.abs(change))}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map(k => (
                <button key={k} onClick={() => key(k)} className="pressable h-[46px] rounded-xl bg-bodega-bg font-extrabold text-[18px] flex items-center justify-center">{k === 'del' ? <Icon name="backspace" /> : k}</button>
              ))}
            </div>
          </div>
        )}

        {(method === 'tarjeta' || method === 'transferencia') && (
          <div className="bodega-card p-5 text-center"><p className="font-extrabold text-[16px] capitalize">Pago con {method}</p><p className="text-[13px] text-bodega-muted mt-1">Confirma cuando recibas el pago.</p></div>
        )}

        {method === 'fiado' && (
          <div className="bodega-card p-3.5 space-y-2.5">
            <p className="text-[13px] font-bold text-bodega-muted">¿A quién se le anota?</p>
            {cust ? (
              <div className="flex items-center justify-between bg-bodega-greenSoft rounded-2xl p-3">
                <div><p className="font-extrabold text-[15px]">{cust.name}</p><p className="text-[12px] text-bodega-muted">Debe {clp(cust.debt)} → quedará en {clp(cust.debt + total)}</p></div>
                <button className="text-[12px] font-bold text-bodega-greenDark" onClick={() => setCustId(null)}>Cambiar</button>
              </div>
            ) : (
              <>
                <input className="inp" placeholder="Buscar cliente" value={search} onChange={e => setSearch(e.target.value)} />
                <div className="max-h-40 overflow-y-auto no-scrollbar space-y-1.5">
                  {storeCustomers.map(c => (
                    <button key={c.id} onClick={() => setCustId(c.id)} className="pressable w-full flex justify-between items-center px-3 py-2.5 rounded-xl bg-bodega-bg text-left"><span className="font-bold text-[14px]">{c.name}</span><span className="text-[12px] text-bodega-muted font-semibold">{clp(c.debt)}</span></button>
                  ))}
                </div>
                <button className="btn-soft w-full !min-h-[44px]" onClick={() => setNewOpen(true)}><Icon name="plus" className="w-4 h-4" />Cliente nuevo</button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="p-4 bg-bodega-bg border-t border-bodega-border safe-b">
        <button onClick={confirm} className="btn-primary w-full !min-h-[56px] text-[16px]">Confirmar venta</button>
      </div>
      <Sheet open={newOpen} onClose={() => setNewOpen(false)}>
        <h3 className="text-[20px] font-extrabold mb-3">Cliente nuevo</h3>
        <div className="space-y-3 mb-4">
          <Field label="Nombre"><input className="inp" value={nc.name} onChange={e => setNc({ ...nc, name: e.target.value })} /></Field>
          <Field label="Teléfono (para avisos por WhatsApp)"><input className="inp" inputMode="tel" placeholder="+56 9 …" value={nc.phone} onChange={e => setNc({ ...nc, phone: e.target.value })} /></Field>
        </div>
        <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={() => setNewOpen(false)}>Cancelar</button><button className="btn-primary" onClick={createClient}>Guardar</button></div>
      </Sheet>
    </div>
  )
}

/* ───────── Venta lista + comprobante interno ───────── */
function Lista() {
  const sale = useApp(s => s.sales.find(x => x.id === s.lastSaleId))
  const allItems = useApp(s => s.saleItems)
  const items = useMemo(() => allItems.filter(i => i.sale_id === sale?.id), [allItems, sale?.id])
  const customer = useApp(s => s.customers.find(c => c.id === sale?.customer_id))
  const store = useApp(selectStore)!
  const company = useApp(s => s.company)
  const [rec, setRec] = useState(false)
  const act = useApp.getState()
  useEffect(() => { if (!sale) act.setScreen('vender') }, [sale])
  if (!sale) return null
  const label = sale.method === 'fiado' && customer ? `${clp(sale.total)} fiado a ${customer.name}` : `${clp(sale.total)} en ${sale.method}`
  const change = sale.method === 'efectivo' && sale.cash_received != null ? sale.cash_received - sale.total : null

  const receiptText = [
    `${company?.name ?? 'Bodega'} · ${store.name}`, `Comprobante interno N° ${folio(sale.id)}`, new Date(sale.created_at).toLocaleString('es-CL'),
    ...items.map(i => `${qtyLabel(i.qty)} x ${i.name}  ${clp(i.price * i.qty)}`), `TOTAL ${clp(sale.total)}`, 'Sin validez tributaria',
  ].join('\n')

  return (
    <div className="max-w-md mx-auto h-full flex flex-col items-center justify-center px-6 text-center">
      <div className="relative mb-6">
        <div className="absolute inset-0 rounded-full bg-bodega-green/20 pulse-ring" />
        <div className="w-24 h-24 rounded-full bg-bodega-greenSoft flex items-center justify-center animate-pop relative z-10">
          <div className="p-4 rounded-full bg-bodega-green text-white shadow-float"><Icon name="check" className="w-10 h-10" stroke={3} /></div>
        </div>
      </div>
      <h1 className="text-[28px] font-extrabold">¡Venta guardada!</h1>
      <p className="text-[17px] font-semibold text-bodega-muted mt-1">{label}</p>
      {change != null && change > 0 && <p className="mt-2 bg-bodega-greenSoft text-bodega-greenDark px-3 py-1 rounded-full text-[14px] font-extrabold">Vuelto: {clp(change)}</p>}
      <div className="w-full space-y-3 mt-8">
        <button onClick={() => act.setScreen('vender')} className="btn-primary w-full !min-h-[56px]">Nueva venta</button>
        <div className="grid grid-cols-2 gap-2.5">
          <button onClick={() => setRec(true)} className="btn bg-white border-2 border-bodega-border !min-h-[52px] font-bold"><Icon name="receipt" />Comprobante</button>
          <button onClick={() => { if (confirm('¿Deshacer esta venta? Se devuelve el stock.')) { act.voidSale(sale.id); toast('Venta deshecha', 'coral') } }} className="btn bg-white border-2 border-bodega-border !min-h-[52px] font-bold">Deshacer</button>
        </div>
      </div>
      <Sheet open={rec} onClose={() => setRec(false)}>
        <div id="receipt" className="font-mono text-[13px] text-bodega-ink">
          <p className="text-center font-extrabold text-[15px]">{company?.name}</p>
          <p className="text-center">{store.name}{store.comuna ? ` · ${store.comuna}` : ''}</p>
          <p className="text-center mt-1">Comprobante interno N° {folio(sale.id)}</p>
          <p className="text-center">{new Date(sale.created_at).toLocaleString('es-CL')}</p>
          <hr className="my-2 border-dashed border-bodega-muted" />
          {items.map(i => <div key={i.id} className="flex justify-between gap-2"><span>{qtyLabel(i.qty)} x {i.name}</span><span>{clp(i.price * i.qty)}</span></div>)}
          <hr className="my-2 border-dashed border-bodega-muted" />
          <div className="flex justify-between font-extrabold text-[15px]"><span>TOTAL</span><span>{clp(sale.total)}</span></div>
          <p className="capitalize">Pago: {sale.method}{customer ? ` (${customer.name})` : ''}</p>
          <p>Atendió: {sale.staff_name}</p>
          <p className="text-center mt-2 text-[11px]">Documento interno sin validez tributaria. No reemplaza la boleta electrónica del SII.</p>
        </div>
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <button className="btn-soft" onClick={() => window.print()}>Imprimir</button>
          <button className="btn-primary" onClick={async () => { try { await navigator.share({ text: receiptText }) } catch { await navigator.clipboard?.writeText(receiptText); toast('Comprobante copiado') } }}>Compartir</button>
        </div>
      </Sheet>
    </div>
  )
}
