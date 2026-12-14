import { useEffect, useMemo, useRef, useState } from 'react'
import { useApp, selectStore, selectStaff } from '../state/store'
import { withPin } from '../ui/PinGate'
import { Icon, Sheet, Field, toast } from '../ui/kit'
import { clp, folio, qtyLabel } from '../lib/format'
import { checkPayments, discountAmount, maxDiscount, priceLines, subtotalOf, type Pay } from '../lib/pos'
import { paymentsOf } from '../lib/cash'
import { METHOD_LABEL, type Discount, type Method, type Product } from '../lib/types'

export default function Vender() {
  const screen = useApp(s => s.screen)
  if (screen === 'cobrar') return <Cobrar />
  if (screen === 'lista') return <Lista />
  return <Catalogo />
}

/* ───────── Catálogo (tarjetas tipográficas, sin ilustraciones) ───────── */
function Catalogo() {
  const store = useApp(selectStore)!
  const staff = useApp(selectStaff)!
  const allProducts = useApp(s => s.products)
  const cart = useApp(s => s.cart)
  const held = useApp(s => s.held)
  const shiftOpen = useApp(s => s.shifts.some(x => x.store_id === s.deviceStoreId && !x.closed_at))
  const [q, setQ] = useState('')
  const [cartOpen, setCartOpen] = useState(false)
  const [scan, setScan] = useState(false)
  const [freeOpen, setFreeOpen] = useState(false)
  const [heldOpen, setHeldOpen] = useState(false)
  const search = useRef<HTMLInputElement>(null)
  const products = useMemo(() => allProducts.filter(p => p.store_id === store.id && p.active), [allProducts, store.id])
  const heldHere = held.filter(h => h.storeId === store.id)

  const qt = q.trim().toLowerCase()
  const filtered = qt ? products.filter(p => p.name.toLowerCase().includes(qt) || p.barcode.includes(qt) || (p.sku ?? '').toLowerCase().includes(qt)) : products
  const priced = priceLines(cart, products)
  const count = priced.reduce((a, l) => a + l.line.qty, 0)
  const total = subtotalOf(priced)
  const act = useApp.getState()

  const addByCode = (code: string): boolean => {
    const c = code.trim().toLowerCase()
    const p = products.find(x => (x.barcode && x.barcode === c) || (x.sku && x.sku.toLowerCase() === c))
    if (!p) return false
    useApp.getState().addToCart(p.id); toast(`${p.name} +1`); return true
  }
  const goCobrar = () => (cart.length ? act.setScreen('cobrar') : toast('Agrega al menos un producto', 'coral'))

  // Atajos: F2 buscar, F8 cobrar
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if (e.key === 'F2') { e.preventDefault(); search.current?.focus(); search.current?.select() }
      if (e.key === 'F8') { e.preventDefault(); useApp.getState().cart.length ? useApp.getState().setScreen('cobrar') : toast('Agrega al menos un producto', 'coral') }
    }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [])

  return (
    <div className="md:flex md:h-full min-h-full">
      <div className="flex-1 min-w-0 px-5 pt-2 pb-40 md:pb-6 md:overflow-y-auto no-scrollbar">
        <div className="flex items-start justify-between gap-3 mb-3">
          <div><h1 className="text-[26px] leading-tight font-extrabold">Punto de venta</h1><p className="text-[13px] text-muted font-medium">Cada venta se confirma con tu PIN</p></div>
          <div className="hidden md:flex items-center gap-1.5 text-[11px] font-semibold text-muted"><kbd className="px-1.5 py-0.5 rounded bg-white border border-line">F2</kbd>buscar<kbd className="ml-2 px-1.5 py-0.5 rounded bg-white border border-line">F8</kbd>cobrar</div>
        </div>
        {!shiftOpen && <div className="mb-3 rounded-xl bg-critSoft text-crit px-4 py-3 text-[13px] font-semibold">Falta abrir la caja para poder cobrar. Ve a Caja y turnos.</div>}
        <div className="relative flex items-center mb-3">
          <span className="absolute left-4 text-muted"><Icon name="search" /></span>
          <input ref={search} value={q} inputMode="search" onChange={e => { const v = e.target.value; /* un código de barras completo se agrega solo; escanear de nuevo suma 1 */ if (/^\d{6,}$/.test(v.trim()) && addByCode(v)) setQ(''); else setQ(v) }} placeholder="Buscar o escanear código de barras (F2)"
            onKeyDown={e => { if (e.key === 'Enter' && q.trim()) { if (addByCode(q)) setQ(''); else if (filtered.length === 1) { useApp.getState().addToCart(filtered[0].id); toast(`${filtered[0].name} +1`); setQ('') } } }}
            className="w-full min-h-[52px] bg-white rounded-xl pl-11 pr-14 text-[15px] font-medium border border-line focus:outline-none focus:border-electric focus:ring-2 focus:ring-electric/20" />
          <button onClick={() => setScan(true)} aria-label="Escanear código de barras" className="pressable absolute right-2 w-10 h-10 rounded-lg bg-electricSoft text-electric flex items-center justify-center"><Icon name="camera" /></button>
        </div>
        <div className="flex gap-2 mb-4 overflow-x-auto no-scrollbar">
          <button onClick={() => setFreeOpen(true)} className="btn-soft !min-h-[40px] !px-3.5 text-[13px] shrink-0"><Icon name="calc" className="w-4 h-4" />Monto libre</button>
          <button onClick={() => (cart.length ? act.holdCart('') : toast('No hay nada que dejar en espera', 'coral'))} className="btn-ghost !min-h-[40px] !px-3.5 text-[13px] shrink-0"><Icon name="pause" className="w-4 h-4" />Dejar en espera</button>
          <button onClick={() => setHeldOpen(true)} className="btn-ghost !min-h-[40px] !px-3.5 text-[13px] shrink-0"><Icon name="clock" className="w-4 h-4" />En espera{heldHere.length ? ` (${heldHere.length})` : ''}</button>
        </div>
        {products.length === 0 && <div className="bodega-card p-6 text-center text-muted font-semibold">Aún no hay productos. Agrégalos en Productos y stock.</div>}
        <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-3">
          {filtered.map(p => <ProductCard key={p.id} p={p} qty={cart.find(c => c.productId === p.id)?.qty ?? 0} />)}
        </div>
      </div>

      <aside className="hidden md:flex w-80 shrink-0 flex-col border-l border-line bg-white p-4">
        <h2 className="text-[15px] font-extrabold mb-2">Venta actual</h2>
        <CartList />
        <div className="flex justify-between font-extrabold text-[18px] mt-3"><span>Subtotal</span><span>{clp(total)}</span></div>
        <button onClick={goCobrar} disabled={!cart.length} className="btn-primary w-full mt-3">Cobrar (F8) <Icon name="next" className="w-4 h-4" /></button>
      </aside>

      <div className="md:hidden fixed left-4 right-4 bottom-[88px] z-20">
        <div className="w-full min-h-[60px] bg-electric text-white rounded-2xl p-1.5 flex items-center justify-between shadow-float gap-2">
          <button onClick={() => (cart.length ? setCartOpen(true) : toast('Agrega un producto primero', 'coral'))} className="pressable flex-1 text-left px-3 py-1.5 rounded-xl">
            <p className="text-[14px] font-extrabold leading-tight">{qtyLabel(count)} {count === 1 ? 'producto' : 'productos'} · {clp(total)}</p>
            <p className="text-[11px] font-semibold text-white/85">Ver carrito</p>
          </button>
          <button onClick={goCobrar} className="pressable shrink-0 min-h-[46px] px-4 rounded-xl bg-white text-electricDark text-[15px] font-extrabold">Cobrar</button>
        </div>
      </div>

      <Sheet open={cartOpen && cart.length > 0} onClose={() => setCartOpen(false)}>
        <div className="flex items-center justify-between mb-3">
          <div><h3 className="text-[20px] font-extrabold">Venta actual</h3><p className="text-[13px] font-semibold text-muted">Subtotal: {clp(total)}</p></div>
          <button onClick={() => { act.clearCart(); setCartOpen(false) }} className="btn-coral !min-h-[36px] !px-3 text-[12px]"><Icon name="trash" className="w-4 h-4" />Vaciar</button>
        </div>
        <CartList />
        <div className="grid grid-cols-2 gap-2.5 mt-4">
          <button className="btn-ghost" onClick={() => setCartOpen(false)}>Seguir</button>
          <button className="btn-primary" onClick={() => { setCartOpen(false); goCobrar() }}>Cobrar</button>
        </div>
      </Sheet>
      {scan && <Scanner onClose={() => setScan(false)} onCode={c => { if (!addByCode(c)) toast(`Código ${c} no está en tus productos`, 'coral') }} />}
      {freeOpen && <FreeAmount onClose={() => setFreeOpen(false)} />}
      {heldOpen && <HeldList storeId={store.id} onClose={() => setHeldOpen(false)} />}
    </div>
  )
}

function FreeAmount({ onClose }: { onClose: () => void }) {
  const [amt, setAmt] = useState(''); const [name, setName] = useState('')
  const add = () => { const n = parseInt(amt || '0', 10); if (!n) return toast('Ingresa un monto', 'coral'); useApp.getState().addFreeLine(name, n); onClose() }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Monto libre</h3>
      <p className="text-[13px] text-muted mb-3">Para cobrar algo que no está en el catálogo. No descuenta stock.</p>
      <div className="space-y-3 mb-4">
        <Field label="Monto (CLP)"><input autoFocus className="inp !text-[22px] !font-extrabold" inputMode="numeric" value={amt} onChange={e => setAmt(e.target.value.replace(/\D/g, ''))} onKeyDown={e => e.key === 'Enter' && add()} /></Field>
        <Field label="Descripción (opcional)"><input className="inp" value={name} onChange={e => setName(e.target.value)} placeholder="Ej: Varios, pan a granel" /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={add}>Agregar</button></div>
    </Sheet>
  )
}

function HeldList({ storeId, onClose }: { storeId: string; onClose: () => void }) {
  const held = useApp(s => s.held).filter(h => h.storeId === storeId)
  const products = useApp(s => s.products)
  const act = useApp.getState()
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">Ventas en espera</h3>
      <div className="space-y-2">
        {held.map(h => {
          const p = priceLines(h.lines, products)
          return (
            <div key={h.id} className="bodega-card p-3.5 flex items-center justify-between gap-2">
              <div className="min-w-0"><p className="font-bold text-[14px] truncate">{h.label}</p><p className="text-[12px] text-muted">{p.length} líneas · {clp(subtotalOf(p))}</p></div>
              <div className="flex gap-1.5 shrink-0">
                <button className="btn-primary !min-h-[38px] !px-3 text-[13px]" onClick={() => { act.resumeHeld(h.id); onClose() }}>Retomar</button>
                <button aria-label="Descartar" className="btn-coral !min-h-[38px] !px-3" onClick={() => act.deleteHeld(h.id)}><Icon name="trash" className="w-4 h-4" /></button>
              </div>
            </div>
          )
        })}
        {!held.length && <p className="text-[13px] text-muted">No hay ventas en espera.</p>}
      </div>
      <button className="btn-ghost w-full mt-3" onClick={onClose}>Cerrar</button>
    </Sheet>
  )
}

function CartList() {
  const cart = useApp(s => s.cart)
  const products = useApp(s => s.products)
  const act = useApp.getState()
  const lines = priceLines(cart, products)
  if (!lines.length) return <p className="text-center text-muted font-semibold py-8 text-[14px]">El carrito está vacío</p>
  return (
    <div className="flex-1 overflow-y-auto no-scrollbar space-y-2">
      {lines.map(({ line, name, price }) => (
        <div key={line.key} className="bg-canvas rounded-xl p-3 flex items-center justify-between gap-2">
          <div className="min-w-0"><p className="font-bold text-[14px] truncate">{name}{line.free && <span className="ml-1.5 text-[10px] font-bold text-electricDark bg-electricSoft px-1.5 py-0.5 rounded">LIBRE</span>}</p><p className="text-[13px] font-semibold text-muted">{clp(price * line.qty)}</p></div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button aria-label="Restar" onClick={() => act.setCartQty(line.key, line.qty - 1)} className="pressable w-8 h-8 rounded-lg bg-white border border-line font-extrabold">−</button>
            <span className="w-7 text-center font-extrabold text-[14px]">{qtyLabel(line.qty)}</span>
            <button aria-label="Sumar" onClick={() => act.setCartQty(line.key, line.qty + 1)} className="pressable w-8 h-8 rounded-lg bg-white border border-line font-extrabold">+</button>
            <button aria-label="Eliminar" onClick={() => act.setCartQty(line.key, 0)} className="pressable w-8 h-8 rounded-lg bg-critSoft text-crit flex items-center justify-center ml-1"><Icon name="trash" className="w-4 h-4" /></button>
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
    <article className={`bodega-card p-3.5 flex flex-col justify-between relative ${qty ? '!border-electric ring-1 ring-electric/30' : ''}`}>
      <p className="font-mono text-[11px] font-semibold text-muted truncate mb-1">{p.barcode || 'Sin código'}</p>
      <h2 className="text-[14px] min-h-[38px] font-bold leading-snug">{p.name}</h2>
      <p className={`text-[12px] font-bold mt-1 ${out ? 'text-crit' : low ? 'text-warn' : 'text-muted'}`}>{out ? 'Sin stock' : `Stock: ${qtyLabel(p.stock)} ${p.unit}${low ? ' · queda poco' : ''}`}</p>
      <p className="text-[22px] leading-none font-extrabold font-display mt-2">{clp(p.price)}<span className="text-[11px] font-semibold text-muted ml-1">{p.unit === 'kg' ? '/ kg' : ''}</span></p>
      <div className="mt-3">
        {qty === 0 ? (
          <button onClick={() => act.addToCart(p.id)} aria-label={`Agregar ${p.name}`} className="pressable w-full min-h-[42px] rounded-xl bg-electricSoft text-electricDark font-bold text-[13px] flex items-center justify-center gap-1.5"><Icon name="plus" className="w-4 h-4" stroke={2.6} />Agregar</button>
        ) : (
          <div className="w-full flex items-center justify-between bg-electricSoft rounded-xl p-1">
            <button onClick={() => act.setCartQty(p.id, qty - 1)} aria-label="Restar" className={`pressable w-9 h-9 rounded-lg flex items-center justify-center font-extrabold ${qty === 1 ? 'bg-critSoft text-crit' : 'bg-white'}`}>{qty === 1 ? <Icon name="trash" className="w-4 h-4" /> : '−'}</button>
            <span className="font-extrabold text-[15px] text-electricDark px-1">{qtyLabel(qty)}</span>
            <button onClick={() => act.addToCart(p.id)} aria-label="Sumar" className="pressable w-9 h-9 rounded-lg bg-electric text-white font-extrabold">+</button>
          </div>
        )}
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
      <p className="text-[13px] text-muted mb-3">{msg}</p>
      {supported && <video ref={video} muted playsInline className="w-full aspect-video rounded-2xl bg-midnight object-cover mb-3" />}
      <form onSubmit={e => { e.preventDefault(); if (manual.trim()) { onCode(manual.trim()); setManual('') } }} className="flex gap-2">
        <input className="inp" placeholder="Código de barras o SKU" value={manual} onChange={e => setManual(e.target.value)} />
        <button className="btn-soft shrink-0">Agregar</button>
      </form>
      <button className="btn-primary w-full mt-3" onClick={onClose}>Listo</button>
    </Sheet>
  )
}

/* ───────── Cobrar: descuento y pago mixto ───────── */
const METHODS: { id: Method; icon: string }[] = [{ id: 'efectivo', icon: 'cash' }, { id: 'tarjeta', icon: 'card' }, { id: 'transferencia', icon: 'transfer' }, { id: 'fiado', icon: 'fiado' }]

function Cobrar() {
  const cart = useApp(s => s.cart)
  const products = useApp(s => s.products)
  const customers = useApp(s => s.customers)
  const discount = useApp(s => s.discount)
  const store = useApp(selectStore)!
  const staff = useApp(selectStaff)!
  const act = useApp.getState()
  const priced = priceLines(cart, products)
  const sub = subtotalOf(priced)
  const disc = discountAmount(sub, discount)
  const cap = maxDiscount(staff.role, sub)
  const total = sub - disc
  const count = priced.reduce((a, l) => a + l.line.qty, 0)

  const [pays, setPays] = useState<Pay[]>([{ method: 'efectivo', amount: total }])
  const [received, setReceived] = useState('')
  const [custId, setCustId] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [newOpen, setNewOpen] = useState(false)
  const [nc, setNc] = useState({ name: '', phone: '' })
  const [discOpen, setDiscOpen] = useState(false)

  useEffect(() => { if (!cart.length) act.setScreen('vender') }, [cart.length])
  // Si cambia el total (descuento) y hay un solo medio, se ajusta solo.
  useEffect(() => { setPays(p => (p.length === 1 ? [{ ...p[0], amount: total }] : p)) }, [total])

  const paid = pays.reduce((a, p) => a + p.amount, 0)
  const remaining = total - paid
  const cashRow = pays.find(p => p.method === 'efectivo')
  const recvNum = received === '' ? (cashRow?.amount ?? 0) : parseInt(received, 10)
  const change = cashRow ? recvNum - cashRow.amount : 0
  const fiadoRow = pays.find(p => p.method === 'fiado')
  const cust = customers.find(c => c.id === custId)
  const storeCustomers = customers.filter(c => c.store_id === store.id && c.active && c.name.toLowerCase().includes(search.toLowerCase()))
  const used = new Set(pays.map(p => p.method))

  const setAmount = (m: Method, v: string) => setPays(ps => ps.map(p => p.method === m ? { ...p, amount: parseInt(v.replace(/\D/g, '') || '0', 10) } : p))
  const addMethod = (m: Method) => setPays(ps => [...ps, { method: m, amount: Math.max(0, total - ps.reduce((a, p) => a + p.amount, 0)) }])
  const removeMethod = (m: Method) => setPays(ps => { const n = ps.filter(p => p.method !== m); if (n.length === 1) n[0] = { ...n[0], amount: total }; return n })
  const switchSingle = (m: Method) => setPays([{ method: m, amount: total }])

  const confirm = () => {
    const err = checkPayments(pays, total, cashRow ? recvNum : null, Boolean(custId))
    if (err) return toast(err, 'coral')
    withPin(() => {
      const r = useApp.getState().confirmSale({ payments: pays, cashReceived: cashRow ? recvNum : null, customerId: custId })
      if ('error' in r) toast(r.error, 'coral')
    }, { always: true, title: pays.some(p => p.method === 'fiado') ? 'PIN para fiar' : 'PIN para cobrar' })
  }
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'F8') { e.preventDefault(); confirm() } }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  })
  const createClient = () => {
    if (!nc.name.trim()) return toast('Escribe el nombre del cliente', 'coral')
    withPin(() => { setCustId(useApp.getState().saveCustomer({ name: nc.name.trim(), phone: nc.phone.trim() })); setNewOpen(false); setNc({ name: '', phone: '' }) })
  }

  return (
    <div className="max-w-md mx-auto h-full flex flex-col">
      <div className="px-4 pt-[max(env(safe-area-inset-top),12px)] pb-2 flex items-center justify-between border-b border-line">
        <button onClick={() => act.setScreen('vender')} className="pressable min-h-[44px] px-3.5 rounded-xl bg-white border border-line inline-flex items-center gap-1.5 text-[14px] font-bold shadow-sm"><Icon name="back" stroke={2.4} />Volver</button>
        <h1 className="text-[20px] font-extrabold">Cobrar</h1><div className="w-[88px]" />
      </div>
      <div className="flex-1 overflow-y-auto no-scrollbar px-5 pb-4 pt-2 space-y-3">
        <div className="text-center py-1.5">
          <p className="text-[13px] font-semibold text-muted">Total a pagar ({qtyLabel(count)} {count === 1 ? 'producto' : 'productos'})</p>
          <p className="text-[38px] leading-tight font-extrabold font-display">{clp(total)}</p>
          {disc > 0 && <p className="text-[12px] font-semibold text-muted">Subtotal {clp(sub)} · descuento −{clp(disc)}</p>}
        </div>

        <button onClick={() => setDiscOpen(true)} className="btn-ghost w-full !min-h-[44px] text-[13px]"><Icon name="percent" className="w-4 h-4" />{disc > 0 ? `Descuento: −${clp(disc)} (cambiar)` : 'Aplicar descuento'}</button>

        {/* Medios de pago */}
        <div className="grid grid-cols-2 gap-2">
          {METHODS.map(m => (
            <button key={m.id} onClick={() => (pays.length === 1 ? switchSingle(m.id) : used.has(m.id) ? removeMethod(m.id) : addMethod(m.id))}
              className={`pressable min-h-[50px] rounded-xl border-2 flex items-center justify-center gap-2 font-bold text-[14px] ${used.has(m.id) ? 'border-electric bg-electricSoft text-electricDark' : 'border-line bg-white'}`}><Icon name={m.icon} />{METHOD_LABEL[m.id]}</button>
          ))}
        </div>
        {pays.length === 1 && (
          <button onClick={() => { const next = METHODS.find(m => !used.has(m.id))!.id; setPays([{ method: pays[0].method, amount: Math.floor(total / 2) }]); addMethod(next) }} className="w-full text-[13px] font-bold text-electricDark py-1">Dividir en varios medios (pago mixto)</button>
        )}

        {pays.length > 1 && (
          <div className="bodega-card p-3.5 space-y-2">
            <div className="flex justify-between text-[12px] font-semibold text-muted"><span>Pago mixto</span><span className={remaining === 0 ? 'text-ok' : 'text-crit'}>{remaining === 0 ? 'Cuadra' : remaining > 0 ? `Faltan ${clp(remaining)}` : `Sobran ${clp(-remaining)}`}</span></div>
            {pays.map(p => (
              <div key={p.method} className="flex items-center gap-2">
                <span className="w-28 text-[13px] font-bold">{METHOD_LABEL[p.method]}</span>
                <input className="inp !min-h-[42px] text-right font-bold" inputMode="numeric" value={p.amount || ''} onChange={e => setAmount(p.method, e.target.value)} />
                <button aria-label="Quitar" className="pressable w-9 h-9 rounded-lg bg-critSoft text-crit flex items-center justify-center shrink-0" onClick={() => removeMethod(p.method)}><Icon name="close" className="w-4 h-4" /></button>
              </div>
            ))}
            {remaining > 0 && <button className="text-[12px] font-bold text-electricDark" onClick={() => setPays(ps => ps.map((p, i) => i === ps.length - 1 ? { ...p, amount: p.amount + remaining } : p))}>Poner lo que falta en {METHOD_LABEL[pays[pays.length - 1].method]}</button>}
          </div>
        )}

        {cashRow && (
          <div className="bodega-card p-3.5">
            <div className="flex justify-between items-center mb-2"><span className="text-[13px] font-bold text-muted">Efectivo recibido (de {clp(cashRow.amount)})</span><span className="text-[20px] font-extrabold">{clp(recvNum)}</span></div>
            <div className="grid grid-cols-5 gap-1 mb-2.5">
              {[1000, 5000, 10000, 20000].map(v => <button key={v} onClick={() => setReceived(String(v))} className={`pressable py-2 rounded-lg text-[11px] font-extrabold ${recvNum === v ? 'bg-electric text-white' : 'bg-canvas'}`}>{clp(v)}</button>)}
              <button onClick={() => setReceived(String(cashRow.amount))} className={`pressable py-2 rounded-lg text-[11px] font-extrabold ${recvNum === cashRow.amount ? 'bg-electric text-white' : 'bg-electricSoft text-electricDark'}`}>Exacto</button>
            </div>
            <div className={`rounded-lg px-3.5 py-2.5 mb-2.5 flex justify-between items-center ${change >= 0 ? 'bg-electricSoft text-electricDark' : 'bg-critSoft text-crit'}`}>
              <span className="font-bold text-[14px]">{change >= 0 ? 'Vuelto:' : 'Falta:'}</span><span className="font-extrabold text-[22px]">{clp(Math.abs(change))}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {['1', '2', '3', '4', '5', '6', '7', '8', '9', 'C', '0', 'del'].map(k => (
                <button key={k} onClick={() => setReceived(v => { const cur = v === '' ? '' : v; return k === 'C' ? '' : k === 'del' ? cur.slice(0, -1) : (cur + k).replace(/^0+/, '').slice(0, 8) })} className="pressable h-[44px] rounded-lg bg-canvas font-extrabold text-[18px] flex items-center justify-center">{k === 'del' ? <Icon name="backspace" /> : k}</button>
              ))}
            </div>
          </div>
        )}

        {fiadoRow && (
          <div className="bodega-card p-3.5 space-y-2.5">
            <p className="text-[13px] font-bold text-muted">¿A quién se le anota el fiado de {clp(fiadoRow.amount)}?</p>
            {cust ? (
              <div className="flex items-center justify-between bg-electricSoft rounded-xl p-3">
                <div><p className="font-extrabold text-[15px]">{cust.name}</p>
                  <p className={`text-[12px] ${cust.credit_limit != null && cust.debt + fiadoRow.amount > cust.credit_limit ? 'text-crit font-bold' : 'text-muted'}`}>Debe {clp(cust.debt)} → quedará en {clp(cust.debt + fiadoRow.amount)}{cust.credit_limit != null ? ` · cupo ${clp(cust.credit_limit)}` : ''}</p></div>
                <button className="text-[12px] font-bold text-electricDark" onClick={() => setCustId(null)}>Cambiar</button>
              </div>
            ) : (
              <>
                <input className="inp" placeholder="Buscar cliente" value={search} onChange={e => setSearch(e.target.value)} />
                <div className="max-h-40 overflow-y-auto no-scrollbar space-y-1.5">
                  {storeCustomers.map(c => <button key={c.id} onClick={() => setCustId(c.id)} className="pressable w-full flex justify-between items-center px-3 py-2.5 rounded-lg bg-canvas text-left"><span className="font-bold text-[14px]">{c.name}</span><span className="text-[12px] text-muted font-semibold">{clp(c.debt)}</span></button>)}
                </div>
                <button className="btn-soft w-full !min-h-[44px]" onClick={() => setNewOpen(true)}><Icon name="plus" className="w-4 h-4" />Cliente nuevo</button>
              </>
            )}
          </div>
        )}
      </div>
      <div className="p-4 bg-canvas border-t border-line safe-b">
        <button onClick={confirm} className="btn-primary w-full !min-h-[56px] text-[16px]">Confirmar venta (F8)</button>
      </div>

      {discOpen && <DiscountSheet sub={sub} cap={cap} role={staff.role} current={discount} onClose={() => setDiscOpen(false)} />}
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

function DiscountSheet({ sub, cap, role, current, onClose }: { sub: number; cap: number; role: string; current: Discount; onClose: () => void }) {
  const [kind, setKind] = useState<'pct' | 'amt'>(current.kind === 'amt' ? 'amt' : 'pct')
  const [val, setVal] = useState(current.kind === 'none' ? '' : String(current.value))
  const d: Discount = val ? { kind, value: parseInt(val, 10) || 0 } : { kind: 'none' }
  const amount = discountAmount(sub, d)
  const over = amount > cap
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Descuento</h3>
      <p className="text-[13px] text-muted mb-3">{role === 'cashier' ? `Como vendedor puedes dar hasta 10% (${clp(cap)}). Para más, pide al jefe.` : 'Como jefe puedes dar el descuento que necesites.'}</p>
      <div className="grid grid-cols-2 gap-2 mb-3">
        {(['pct', 'amt'] as const).map(k => <button key={k} onClick={() => setKind(k)} className={`pressable min-h-[44px] rounded-xl border-2 font-bold text-[14px] ${kind === k ? 'border-electric bg-electricSoft text-electricDark' : 'border-line'}`}>{k === 'pct' ? 'Porcentaje %' : 'Monto $'}</button>)}
      </div>
      <input autoFocus className="inp !text-[20px] !font-extrabold" inputMode="numeric" value={val} onChange={e => setVal(e.target.value.replace(/\D/g, ''))} placeholder={kind === 'pct' ? 'Ej: 5' : 'Ej: 500'} />
      <p className={`text-[13px] font-semibold mt-2 ${over ? 'text-crit' : 'text-muted'}`}>{over ? `Supera el máximo permitido (${clp(cap)})` : amount > 0 ? `Descuento: −${clp(amount)} · total ${clp(sub - amount)}` : ' '}</p>
      <div className="grid grid-cols-2 gap-2.5 mt-3">
        <button className="btn-ghost" onClick={() => { useApp.getState().setDiscount({ kind: 'none' }); onClose() }}>Quitar</button>
        <button className="btn-primary" disabled={over} onClick={() => { useApp.getState().setDiscount(d); onClose() }}>Aplicar</button>
      </div>
    </Sheet>
  )
}

/* ───────── Venta lista + comprobante interno ───────── */
function Lista() {
  const sale = useApp(s => s.sales.find(x => x.id === s.lastSaleId))
  const allItems = useApp(s => s.saleItems)
  const allPays = useApp(s => s.salePayments)
  const items = useMemo(() => allItems.filter(i => i.sale_id === sale?.id), [allItems, sale?.id])
  const customer = useApp(s => s.customers.find(c => c.id === sale?.customer_id))
  const store = useApp(selectStore)!
  const company = useApp(s => s.company)
  const [rec, setRec] = useState(false)
  const act = useApp.getState()
  useEffect(() => { if (!sale) act.setScreen('vender') }, [sale])
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'F8' || e.key === 'Enter') { e.preventDefault(); useApp.getState().setScreen('vender') } }
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h)
  }, [])
  if (!sale) return null
  const pays = paymentsOf(sale, allPays)
  const cashPay = pays.find(p => p.method === 'efectivo')
  const change = cashPay && sale.cash_received != null ? sale.cash_received - cashPay.amount : null
  const label = pays.length > 1 ? `${clp(sale.total)} en pago mixto` : sale.method === 'fiado' && customer ? `${clp(sale.total)} fiado a ${customer.name}` : `${clp(sale.total)} en ${sale.method}`

  const receiptText = [
    `${company?.name ?? 'SYNTECH Bodega'} · ${store.name}`, `Comprobante interno N° ${folio(sale.id)}`, new Date(sale.created_at).toLocaleString('es-CL'),
    ...items.map(i => `${qtyLabel(i.qty)} x ${i.name}  ${clp(i.price * i.qty)}`),
    ...(sale.discount ? [`Descuento -${clp(sale.discount)}`] : []), `TOTAL ${clp(sale.total)}`, 'Sin validez tributaria',
  ].join('\n')

  return (
    <div className="max-w-md mx-auto h-full flex flex-col items-center justify-center px-6 text-center">
      <div className="relative mb-6">
        <div className="absolute inset-0 rounded-full bg-electric/20 pulse-ring" />
        <div className="w-24 h-24 rounded-full bg-electricSoft flex items-center justify-center animate-pop relative z-10">
          <div className="p-4 rounded-full bg-electric text-white shadow-float"><Icon name="check" className="w-10 h-10" stroke={3} /></div>
        </div>
      </div>
      <h1 className="text-[28px] font-extrabold">¡Venta guardada!</h1>
      <p className="text-[17px] font-semibold text-muted mt-1">{label}</p>
      {change != null && change > 0 && <p className="mt-2 bg-electricSoft text-electricDark px-3 py-1 rounded-full text-[14px] font-extrabold">Vuelto: {clp(change)}</p>}
      <div className="w-full space-y-3 mt-8">
        <button onClick={() => act.setScreen('vender')} className="btn-primary w-full !min-h-[56px]">Nueva venta</button>
        <div className="grid grid-cols-2 gap-2.5">
          <button onClick={() => setRec(true)} className="btn bg-white border-2 border-line !min-h-[52px] font-bold"><Icon name="receipt" />Comprobante</button>
          <button onClick={() => { if (confirm('¿Deshacer esta venta? Se devuelve el stock.')) { withPin(() => { useApp.getState().voidSale(sale.id); toast('Venta deshecha', 'coral') }, { always: true, title: 'PIN para deshacer la venta' }) } }} className="btn bg-white border-2 border-line !min-h-[52px] font-bold">Deshacer</button>
        </div>
      </div>
      <Sheet open={rec} onClose={() => setRec(false)}>
        <div id="receipt" className="font-mono text-[13px] text-midnight">
          <p className="text-center font-extrabold text-[15px]">{company?.name}</p>
          <p className="text-center">{store.name}{store.comuna ? ` · ${store.comuna}` : ''}</p>
          <p className="text-center mt-1">Comprobante interno N° {folio(sale.id)}</p>
          <p className="text-center">{new Date(sale.created_at).toLocaleString('es-CL')}</p>
          <hr className="my-2 border-dashed border-muted" />
          {items.map(i => <div key={i.id} className="flex justify-between gap-2"><span>{qtyLabel(i.qty)} x {i.name}</span><span>{clp(i.price * i.qty)}</span></div>)}
          <hr className="my-2 border-dashed border-muted" />
          {sale.discount ? <div className="flex justify-between"><span>Descuento</span><span>-{clp(sale.discount)}</span></div> : null}
          <div className="flex justify-between font-extrabold text-[15px]"><span>TOTAL</span><span>{clp(sale.total)}</span></div>
          {pays.map(p => <div key={p.method} className="flex justify-between"><span>{METHOD_LABEL[p.method]}{p.method === 'fiado' && customer ? ` (${customer.name})` : ''}</span><span>{clp(p.amount)}</span></div>)}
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
