import { create } from 'zustand'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { supabase, cloudConfigured } from '../lib/supabase'
import { hashPin, newSalt, verifyPin } from '../lib/pin'
import { friendlyError, isNetworkError } from '../lib/errors'
import { nowIso, uid } from '../lib/format'
import { guessIcon } from '../lib/icons'
import type { ImportRow } from '../lib/importar'
import { summarizeShift } from '../lib/cash'
import { buildDemo } from './seed'
import { isBossRole } from '../nav'
import type {
  CartLine, CashMovement, Company, Customer, Discount, FiadoMovement, HeldSale, Lot, Method, Payable, Product, Purchase, PurchaseItem, Role, Sale, SaleItem, SalePayment, Shift,
  Staff, StockMovement, StockReason, Store, Supplier, Transfer, TransferItem,
} from '../lib/types'
import { checkPayments, discountAmount, maxDiscount, priceLines, stockProblem, subtotalOf, type Pay } from '../lib/pos'

export interface Data {
  company: Company | null
  stores: Store[]
  staff: Staff[]
  products: Product[]
  customers: Customer[]
  shifts: Shift[]
  sales: Sale[]
  saleItems: SaleItem[]
  salePayments: SalePayment[]
  fiado: FiadoMovement[]
  cashMovs: CashMovement[]
  suppliers: Supplier[]
  lots: Lot[]
  transfers: Transfer[]
  transferItems: TransferItem[]
  purchases: Purchase[]
  purchaseItems: PurchaseItem[]
  payables: Payable[]
  stockMovs: StockMovement[]
}
const emptyData = (): Data => ({
  company: null, stores: [], staff: [], products: [], customers: [], shifts: [],
  sales: [], saleItems: [], salePayments: [], fiado: [], cashMovs: [],
  suppliers: [], lots: [], transfers: [], transferItems: [], purchases: [], purchaseItems: [], payables: [], stockMovs: [],
})

/** Descuenta de los lotes del producto, primero el que vence antes (FEFO). */
function consumeLots(lots: Lot[], productId: string, qty: number): Lot[] {
  let left = qty
  const mine = lots.filter(l => l.product_id === productId && l.qty_remaining > 0)
    .sort((a, b) => (a.expires_on ?? '9999') < (b.expires_on ?? '9999') ? -1 : (a.expires_on ?? '9999') > (b.expires_on ?? '9999') ? 1 : a.received_at < b.received_at ? -1 : 1)
  const take = new Map<string, number>()
  for (const l of mine) { if (left <= 0) break; const t = Math.min(l.qty_remaining, left); take.set(l.id, t); left -= t }
  return lots.map(l => take.has(l.id) ? { ...l, qty_remaining: l.qty_remaining - take.get(l.id)! } : l)
}

/** Operación pendiente de enviar: una llamada a una función del servidor (RPC). El servidor valida todo; el cliente no escribe tablas. */
export interface Op { id: string; rpc: string; args: Record<string, any>; attempts: number }
type NewOp = { rpc: string; args: Record<string, any> }

export type Mode = 'none' | 'demo' | 'cloud'
export type Screen = 'vender' | 'cobrar' | 'lista'

interface Persisted extends Data { held?: HeldSale[]; outbox: Op[]; deviceStoreId: string | null; mode: Mode; staffId?: string | null; token?: string | null; tokenExp?: string | null }

interface AppState extends Data {
  ready: boolean
  mode: Mode
  userEmail: string | null
  userId: string | null
  online: boolean
  syncing: boolean
  syncError: string | null
  lastSyncAt: string | null
  outbox: Op[]
  deviceStoreId: string | null
  staffId: string | null // quién tiene el turno (PIN)
  token: string | null // token de turno entregado por el servidor al verificar el PIN
  tokenExp: string | null
  cart: CartLine[]
  discount: Discount
  held: HeldSale[]
  screen: Screen
  lastSaleId: string | null

  // arranque / sesión
  init(): Promise<void>
  signIn(email: string, password: string): Promise<string | null>
  signUp(email: string, password: string): Promise<string | null>
  signOut(): Promise<void>
  startDemo(): Promise<void>
  createCompany(a: { company: string; store: string; comuna: string; ownerName: string; pin: string; password: string }): Promise<string | null>

  // sync
  pull(): Promise<void>
  flush(): Promise<void>
  setOnline(v: boolean): void

  // dispositivo y turno de usuario
  setDeviceStore(id: string): void
  loginPin(pin: string): Promise<string | null>
  loginPassword(id: string, password: string): Promise<string | null>
  logoutStaff(): void

  // carrito
  setScreen(s: Screen): void
  /** Devuelve un mensaje si no hay stock suficiente (y no agrega nada). */
  addToCart(productId: string, qty?: number): string | null
  addFreeLine(name: string, price: number): void
  setCartQty(key: string, qty: number): string | null
  clearCart(): void
  setDiscount(d: Discount): void
  holdCart(label: string): void
  resumeHeld(id: string): void
  deleteHeld(id: string): void

  // ventas
  confirmSale(a: { payments: Pay[]; cashReceived?: number | null; customerId?: string | null }): Sale | { error: string }
  voidSale(id: string): void

  // productos
  saveProduct(p: Partial<Product> & { name: string; price: number }): string
  /** Carga inicial: crea los productos nuevos (con su stock) y actualiza nombre, precio y costo de los que ya existen. Solo jefe. */
  importProducts(rows: ImportRow[]): { created: number; updated: number }
  archiveProduct(id: string): void
  restock(productId: string, qty: number, cost: number | null, note: string, lot?: string, expires?: string | null): void
  adjustStock(productId: string, delta: number, reason: 'merma' | 'ajuste', note: string): string | null

  // traspasos entre bodegas (solo jefe)
  createTransfer(a: { from: string; to: string; items: { productId: string; qty: number }[]; note: string }): Transfer | { error: string }
  receiveTransfer(id: string): void
  cancelTransfer(id: string): void

  // compras y proveedores (solo jefe)
  saveSupplier(s: Partial<Supplier> & { name: string }): string
  savePurchase(a: { id?: string; store_id: string; supplier_id: string; items: { product_id: string; qty: number; unit_cost: number }[]; expected_on: string | null; note: string; send: boolean }): string
  sendPurchase(id: string): void
  cancelPurchase(id: string): void
  receivePurchase(purchaseId: string, items: { item_id: string; qty: number; lot: string; expires_on: string | null }[]): void
  payPayable(id: string, method: string): void

  // fiado
  saveCustomer(c: Partial<Customer> & { name: string }): string
  addFiado(customerId: string, amount: number, detail: string): void
  addAbono(customerId: string, amount: number, method: string): void
  markNotice(customerId: string): void

  // caja
  openShift(openingCash: number): void
  closeShift(countedCash: number, note: string): void
  addCashMovement(type: CashMovement['type'], amount: number, note: string): void

  // administración
  saveStoreConfig(storeId: string, cupoFiado: number | null): void
  addStore(name: string, comuna: string): Promise<string | null>
  saveStaff(a: { id?: string; name: string; role: Role; store_id: string | null; pin?: string; password?: string }): Promise<string | null>
  deactivateStaff(id: string): Promise<string | null>
}

const DATA_KEYS: (keyof Data)[] = ['company', 'stores', 'staff', 'products', 'customers', 'shifts', 'sales', 'saleItems', 'salePayments', 'fiado', 'cashMovs', 'suppliers', 'lots', 'transfers', 'transferItems', 'purchases', 'purchaseItems', 'payables', 'stockMovs']
const KEEP_DAYS = 60

const storageKey = (mode: Mode, userId: string | null) => (mode === 'demo' ? 'bodega:demo' : `bodega:cloud:${userId}`)

export const useApp = create<AppState>((set, get) => {
  /** Encola una operación y trata de enviarla. */
  const enqueue = (...ops: NewOp[]) => {
    if (get().mode !== 'cloud') return
    const p_token = get().token
    set(s => ({ outbox: [...s.outbox, ...ops.map(o => ({ ...o, args: { p_token, ...o.args }, id: uid(), attempts: 0 }))] }))
    void get().flush()
  }
  /** Llamada inmediata al servidor (para acciones que no pueden quedar en cola, como crear usuarios con PIN). */
  const callNow = async (rpc: string, args: Record<string, any>): Promise<string | null> => {
    if (!supabase) return 'Sin conexión con el servidor.'
    if (!navigator.onLine) return 'Necesitas internet para esto.'
    const { error } = await supabase.rpc(rpc, { p_token: get().token, ...args })
    if (error) return friendlyError(error.message)
    await get().pull()
    return null
  }
  const currentStaff = () => get().staff.find(s => s.id === get().staffId) ?? null
  const staffName = () => currentStaff()?.name ?? ''
  const productRpc = (p: Product, initialStock = 0): NewOp => ({ rpc: 'guardar_producto', args: {
    p_id: p.id, p_store_id: p.store_id, p_name: p.name, p_unit: p.unit, p_barcode: p.barcode || null, p_price: p.price, p_cost: p.cost,
    p_min_stock: p.min_stock, p_icon: p.icon, p_active: p.active, p_initial_stock: initialStock, p_sku: p.sku || null,
  } })
  const openShiftFor = (storeId: string | null) =>
    get().shifts.find(s => s.store_id === storeId && !s.closed_at) ?? null

  const mov = (p: Product, delta: number, reason: StockReason, note: string): StockMovement =>
    ({ id: uid(), store_id: p.store_id, product_id: p.id, delta, reason, note, staff_name: staffName(), created_at: nowIso() })
  const newLot = (p: Product, qty: number, code: string, expires: string | null): Lot =>
    ({ id: uid(), store_id: p.store_id, product_id: p.id, lot_code: code, expires_on: expires || null, qty_initial: qty, qty_remaining: qty, received_at: nowIso() })

  return {
    ...emptyData(),
    ready: false, mode: 'none', userEmail: null, userId: null,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    syncing: false, syncError: null, lastSyncAt: null, outbox: [], deviceStoreId: null,
    staffId: null, token: null, tokenExp: null, cart: [], discount: { kind: 'none' }, held: [], screen: 'vender', lastSaleId: null,

    /* ───────── sesión ───────── */
    async init() {
      const savedMode = (localStorage.getItem('bodega:mode') as Mode | null) ?? 'none'
      if (cloudConfigured && supabase) {
        const { data } = await supabase.auth.getSession()
        const u = data.session?.user
        if (u) {
          const snap = await idbGet<Persisted>(storageKey('cloud', u.id))
          const live = snap?.token && snap.tokenExp && new Date(snap.tokenExp).getTime() > Date.now()
          set({ ...emptyData(), ...(snap ?? {}), held: snap?.held ?? [], outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: u.id, userEmail: u.email ?? null, ready: true,
            staffId: live ? snap!.staffId ?? null : null, token: live ? snap!.token ?? null : null, tokenExp: live ? snap!.tokenExp ?? null : null })
          void get().pull()
          return
        }
      }
      if (savedMode === 'demo') {
        const snap = await idbGet<Persisted>(storageKey('demo', null))
        if (snap) { set({ ...snap, held: snap.held ?? [], salePayments: snap.salePayments ?? [], mode: 'demo', ready: true, staffId: null, token: null, tokenExp: null }); return }
      }
      set({ ready: true, mode: 'none' })
    },
    async signIn(email, password) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error || !data.user) return error?.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error?.message ?? 'No se pudo iniciar sesión.'
      localStorage.setItem('bodega:mode', 'cloud')
      const snap = await idbGet<Persisted>(storageKey('cloud', data.user.id))
      set({ ...emptyData(), ...(snap ?? {}), outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: data.user.id, userEmail: data.user.email ?? null, staffId: null, token: null, tokenExp: null })
      await get().pull()
      // Si la empresa tiene más de una bodega se pregunta a cuál ingresar; con una sola entra directo.
      const act = get().stores.filter(x => x.active)
      set({ deviceStoreId: act.length === 1 ? act[0].id : null })
      return null
    },
    async signUp(email, password) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const { data, error } = await supabase.auth.signUp({ email, password })
      if (error) return error.message
      if (!data.session) return 'Te enviamos un correo para confirmar tu cuenta. Confírmalo y vuelve a iniciar sesión.'
      return get().signIn(email, password)
    },
    async signOut() {
      const { mode, userId, token } = get()
      if (mode === 'cloud' && supabase) { if (token) await supabase.rpc('cerrar_sesion_equipo', { p_token: token }); await supabase.auth.signOut() }
      if (mode === 'demo') { await idbDel(storageKey('demo', null)); localStorage.removeItem('bodega:mode') }
      void userId
      set({ ...emptyData(), mode: 'none', userEmail: null, userId: null, staffId: null, token: null, tokenExp: null, cart: [], outbox: [], deviceStoreId: null, screen: 'vender' })
    },
    async startDemo() {
      const d = await buildDemo()
      localStorage.setItem('bodega:mode', 'demo')
      set({ ...d, mode: 'demo', outbox: [], deviceStoreId: null, staffId: null, cart: [], screen: 'vender' })
    },
    async createCompany({ company, store, comuna, ownerName, pin, password }) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const { error } = await supabase.rpc('crear_empresa', { p_company: company, p_store_id: uid(), p_store: store, p_comuna: comuna, p_owner_name: ownerName, p_owner_pin: pin, p_owner_password: password })
      if (error) return friendlyError(error.message)
      await get().pull()
      const st = get().stores[0]
      if (st) set({ deviceStoreId: st.id })
      return null
    },

    /* ───────── sync ───────── */
    setOnline(v) { set({ online: v }); if (v) void get().flush() },
    async flush() {
      const { mode, syncing, company } = get()
      if (mode !== 'cloud' || !supabase || syncing || !company) return
      if (!navigator.onLine) return
      set({ syncing: true })
      try {
        while (get().outbox.length) {
          const op = get().outbox[0]
          let error: { message: string } | null = null
          try { ({ error } = await supabase.rpc(op.rpc, op.args)) } catch (e: any) { error = { message: 'network ' + (e?.message ?? '') } }
          if (!error) { set(s => ({ outbox: s.outbox.filter(o => o.id !== op.id) })); continue }
          if (isNetworkError(error.message)) { set({ syncError: 'Sin conexión. Se enviará cuando vuelva internet.' }); break }
          // El servidor rechazó la operación (regla de negocio, permiso o sesión vencida): se descarta para no bloquear la cola
          // y se vuelve a bajar el estado real del servidor, que es el que manda.
          console.warn('Operación rechazada por el servidor', op.rpc, error.message)
          set(s => ({ outbox: s.outbox.filter(o => o.id !== op.id), syncError: `${friendlyError(error!.message)} (se deshizo un cambio)` }))
        }
        if (get().outbox.length === 0) { const err = get().syncError; await get().pull(); if (!get().syncError && !err?.includes('deshizo')) set({ syncError: null }) }
      } finally { set({ syncing: false }) }
    },
    async pull() {
      const { mode, outbox } = get()
      if (mode !== 'cloud' || !supabase || !navigator.onLine) return
      if (outbox.length) { void get().flush(); return }
      try {
        const sb = supabase
        const since = new Date(Date.now() - KEEP_DAYS * 86400000).toISOString()
        const all = async <T,>(table: string, build?: (q: any) => any): Promise<T[]> => {
          const out: T[] = []
          for (let from = 0; ; from += 1000) {
            let q: any = sb.from(table).select('*')
            if (build) q = build(q)
            const { data, error } = await q.range(from, from + 999)
            if (error) throw error
            out.push(...(data as T[]))
            if (!data || data.length < 1000) break
          }
          return out
        }
        const { data: prof } = await sb.from('perfiles').select('company_id').maybeSingle()
        if (!prof) { set({ ready: true }); return } // cuenta nueva: falta crear empresa
        const [companies, stores, staff, products, customers, shifts, sales, fiado, cashMovs, suppliers, lots, transfers, transferItems, purchases, purchaseItems, payables, stockMovs] = await Promise.all([
          all<Company>('empresas'), all<Store>('bodegas'), all<Staff>('equipo'), all<Product>('productos'), all<Customer>('clientes'),
          all<Shift>('turnos_caja', q => q.gte('opened_at', since).order('opened_at', { ascending: false })),
          all<any>('ventas', q => q.gte('created_at', since).select('*, ventas_detalle(*), ventas_pagos(*)').order('created_at', { ascending: false })),
          all<FiadoMovement>('movimientos_fiado', q => q.order('created_at', { ascending: false })),
          all<CashMovement>('movimientos_caja', q => q.gte('created_at', since)),
          all<Supplier>('proveedores'), all<any>('lotes_producto', q => q.gt('qty_remaining', 0)),
          all<Transfer>('traspasos', q => q.gte('created_at', since).order('created_at', { ascending: false })), all<any>('traspasos_detalle'),
          all<Purchase>('ordenes_compra', q => q.gte('created_at', since).order('created_at', { ascending: false })), all<any>('ordenes_compra_detalle'),
          all<any>('cuentas_por_pagar', q => q.or(`paid_at.is.null,created_at.gte.${since}`)),
          all<any>('movimientos_stock', q => q.gte('created_at', since).order('created_at', { ascending: false })),
        ])
        if (get().outbox.length) return // cambió mientras bajaba: no pisar datos locales
        const num = (v: any) => Number(v)
        const saleItems: SaleItem[] = [], salePayments: SalePayment[] = []
        const salesClean: Sale[] = sales.map(({ ventas_detalle, ventas_pagos, ...s }: any) => {
          for (const i of ventas_detalle ?? []) saleItems.push({ ...i, qty: num(i.qty) })
          for (const p of ventas_pagos ?? []) salePayments.push(p)
          return s
        })
        set({
          company: companies[0] ?? null, stores, staff, customers: customers.map(c => ({ ...c, debt: num(c.debt), credit_limit: c.credit_limit == null ? null : num(c.credit_limit) })),
          products: products.map(p => ({ ...p, stock: num(p.stock), min_stock: num(p.min_stock), barcode: p.barcode ?? '', sku: p.sku ?? '' })),
          suppliers: suppliers.map(x => ({ ...x, payment_days: num(x.payment_days), rut: x.rut ?? '', phone: x.phone ?? '', email: x.email ?? '' })),
          lots: lots.map(l => ({ ...l, qty_initial: num(l.qty_initial), qty_remaining: num(l.qty_remaining), lot_code: l.lot_code ?? '' })),
          transfers: transfers.map(t => ({ ...t, note: t.note ?? '' })),
          transferItems: transferItems.map(i => ({ ...i, qty: num(i.qty), price: num(i.price), cost: num(i.cost) })),
          purchases: purchases.map(p => ({ ...p, note: p.note ?? '' })),
          purchaseItems: purchaseItems.map(i => ({ ...i, qty_ordered: num(i.qty_ordered), qty_received: num(i.qty_received), unit_cost: num(i.unit_cost) })),
          payables: payables.map(p => ({ ...p, amount: num(p.amount) })),
          stockMovs: stockMovs.map(m => ({ ...m, delta: num(m.delta), note: m.note ?? '', staff_name: m.staff_name ?? '' })),
          shifts, sales: salesClean, saleItems, salePayments, fiado, cashMovs, lastSyncAt: nowIso(), syncError: null,
        })
      } catch (e: any) {
        set({ syncError: e?.message ?? 'No se pudo sincronizar' })
      }
    },

    /* ───────── dispositivo / turno ───────── */
    setDeviceStore(id) { set({ deviceStoreId: id, cart: [], screen: 'vender' }) },
    async loginPin(pin) {
      const storeId = get().deviceStoreId
      if (get().mode === 'demo') {
        const cands = get().staff.filter(x => x.active && (x.store_id === null || x.store_id === storeId))
        for (const c of cands) {
          if (await verifyPin(pin, c.pin_hash ?? '', c.pin_salt ?? '')) { set({ staffId: c.id }); return null }
        }
        return 'PIN incorrecto, intenta de nuevo.'
      }
      // Nube: el servidor busca de quién es el PIN (único en la empresa) y bloquea tras 5 intentos fallidos.
      if (!supabase || !navigator.onLine) return 'Necesitas internet para identificarte.'
      const { data, error } = await supabase.rpc('ingresar_con_pin', { p_pin: pin, p_store_id: storeId })
      if (error) return friendlyError(error.message)
      const r = data as { ok: boolean; error?: string; left?: number; token?: string; staff_id?: string; expires_at?: string }
      if (!r.ok) return r.error === 'bloqueado' ? 'Demasiados intentos. Espera 5 minutos o pide ayuda al jefe.' : `PIN incorrecto${r.left ? ` (te quedan ${r.left} intentos)` : ''}.`
      if (!get().staff.some(x => x.id === r.staff_id)) await get().pull()
      set({ staffId: r.staff_id!, token: r.token!, tokenExp: r.expires_at ?? null })
      return null
    },
    async loginPassword(id, password) {
      const s = get().staff.find(x => x.id === id && x.active && isBossRole(x.role))
      if (!s) return 'Usuario no encontrado.'
      if (get().mode === 'demo') {
        if (!(await verifyPin(password, s.pass_hash ?? '', s.pass_salt ?? ''))) return 'Contraseña incorrecta.'
        set({ staffId: id })
        return null
      }
      if (!supabase || !navigator.onLine) return 'Necesitas internet para entrar como jefe.'
      const { data, error } = await supabase.rpc('ingresar_con_clave', { p_staff_id: id, p_pin: password, p_store_id: get().deviceStoreId })
      if (error) return friendlyError(error.message)
      const r = data as { ok: boolean; error?: string; left?: number; token?: string; expires_at?: string }
      if (!r.ok) return r.error === 'bloqueado' ? 'Demasiados intentos. Espera 5 minutos.' : `Contraseña incorrecta${r.left ? ` (te quedan ${r.left} intentos)` : ''}.`
      set({ staffId: id, token: r.token!, tokenExp: r.expires_at ?? null })
      return null
    },
    logoutStaff() {
      const { mode, token } = get()
      if (mode === 'cloud' && token && supabase && navigator.onLine) void supabase.rpc('cerrar_sesion_equipo', { p_token: token })
      set({ staffId: null, token: null, tokenExp: null })
    },

    /* ───────── carrito ───────── */
    setScreen(screen) { set({ screen }) },
    addToCart(productId, qty = 1) {
      const r3 = (n: number) => Math.round(n * 1000) / 1000
      const p = get().products.find(x => x.id === productId)
      const ex = get().cart.find(c => c.productId === productId)
      if (p) { const err = stockProblem(p, r3((ex?.qty ?? 0) + qty), ex?.qty ?? 0); if (err) return err }
      set(s => ({ cart: ex ? s.cart.map(c => c.key === ex.key ? { ...c, qty: r3(c.qty + qty) } : c) : [...s.cart, { key: productId, productId, qty }] }))
      return null
    },
    addFreeLine(name, price) {
      if (!(price > 0)) return
      set(s => ({ cart: [...s.cart, { key: uid(), qty: 1, free: { name: name.trim() || 'Monto libre', price: Math.round(price) } }] }))
    },
    setCartQty(key, qty) {
      const line = get().cart.find(c => c.key === key)
      const p = line?.productId ? get().products.find(x => x.id === line.productId) : undefined
      if (p && qty > (line?.qty ?? 0)) { const err = stockProblem(p, qty, line?.qty ?? 0); if (err) return err }
      set(s => ({ cart: qty <= 0 ? s.cart.filter(c => c.key !== key) : s.cart.map(c => c.key === key ? { ...c, qty } : c) }))
      return null
    },
    clearCart() { set({ cart: [], discount: { kind: 'none' } }) },
    setDiscount(discount) { set({ discount }) },
    holdCart(label) {
      const { cart, discount, deviceStoreId } = get()
      if (!cart.length || !deviceStoreId) return
      const h: HeldSale = { id: uid(), storeId: deviceStoreId, label: label.trim() || `Espera ${get().held.filter(x => x.storeId === deviceStoreId).length + 1}`, lines: cart, discount, at: nowIso() }
      set(s => ({ held: [...s.held, h], cart: [], discount: { kind: 'none' } }))
    },
    resumeHeld(id) {
      const h = get().held.find(x => x.id === id)
      if (!h) return
      // si había algo en el carrito, pasa a espera para no perderlo
      if (get().cart.length) get().holdCart('')
      set(s => ({ cart: h.lines, discount: h.discount, held: s.held.filter(x => x.id !== id) }))
    },
    deleteHeld(id) { set(s => ({ held: s.held.filter(x => x.id !== id) })) },

    /* ───────── ventas ───────── */
    confirmSale({ payments, cashReceived = null, customerId = null }) {
      const { cart, products, deviceStoreId, discount } = get()
      const shift = openShiftFor(deviceStoreId)
      if (!deviceStoreId) return { error: 'Falta elegir la bodega.' }
      if (!shift) return { error: 'Abre la caja antes de vender.' }
      if (!cart.length) return { error: 'El carrito está vacío.' }
      for (const c of cart) {
        const p = c.productId ? products.find(x => x.id === c.productId) : undefined
        const err = p ? stockProblem(p, c.qty) : null
        if (err) return { error: err }
      }
      const priced = priceLines(cart, products)
      const sub = subtotalOf(priced)
      const disc = discountAmount(sub, discount)
      const role = currentStaff()?.role ?? 'cashier'
      if (disc > maxDiscount(role, sub)) return { error: role === 'cashier' ? 'Un vendedor puede dar hasta 10% de descuento.' : 'El descuento no es válido.' }
      const total = sub - disc
      if (total <= 0) return { error: 'El total debe ser mayor a 0.' }
      const err = checkPayments(payments, total, cashReceived, Boolean(customerId))
      if (err) return { error: err }
      const fiadoAmt = payments.find(p => p.method === 'fiado')?.amount ?? 0
      if (fiadoAmt > 0) {
        const cu = get().customers.find(c => c.id === customerId)
        if (!cu) return { error: 'Cliente no encontrado.' }
        if (cu.credit_limit != null && cu.debt + fiadoAmt > cu.credit_limit) return { error: `Supera el cupo de ${cu.name} (cupo ${cu.credit_limit}, debe ${cu.debt}).` }
      }
      const hasCash = payments.some(p => p.method === 'efectivo')
      const sale: Sale = {
        id: uid(), store_id: deviceStoreId, shift_id: shift.id, staff_id: get().staffId, staff_name: staffName(),
        customer_id: fiadoAmt > 0 ? customerId : null, method: payments.length === 1 ? payments[0].method : 'mixto', total,
        subtotal: sub, discount: disc, cash_received: hasCash ? cashReceived : null, voided: false, created_at: nowIso(),
      }
      const items: SaleItem[] = priced.map(x => ({ id: uid(), sale_id: sale.id, product_id: x.line.productId ?? null, name: x.name, qty: x.line.qty, price: x.price, cost: x.cost }))
      const pays: SalePayment[] = payments.map(p => ({ id: uid(), sale_id: sale.id, method: p.method, amount: p.amount }))
      const mov: FiadoMovement | null = fiadoAmt > 0 ? {
        id: uid(), store_id: deviceStoreId, customer_id: customerId!, sale_id: sale.id, shift_id: shift.id, type: 'fiado', method: null,
        amount: fiadoAmt, detail: items.map(i => i.name).join(', ').slice(0, 200), staff_name: staffName(), created_at: sale.created_at,
      } : null
      set(s => ({
        sales: [...s.sales, sale], saleItems: [...s.saleItems, ...items], salePayments: [...s.salePayments, ...pays],
        products: s.products.map(p => { const l = priced.find(x => x.line.productId === p.id); return l ? { ...p, stock: p.stock - l.line.qty } : p }),
        fiado: mov ? [...s.fiado, mov] : s.fiado,
        customers: mov ? s.customers.map(c => c.id === customerId ? { ...c, debt: c.debt + fiadoAmt } : c) : s.customers,
        cart: [], discount: { kind: 'none' }, lastSaleId: sale.id, screen: 'lista',
      }))
      // Solo se envía qué producto, cuántos y cómo paga; el precio, el total y el tope de descuento los valida el servidor.
      enqueue({ rpc: 'crear_venta', args: {
        p_id: sale.id, p_store_id: deviceStoreId,
        p_items: priced.map(x => x.line.free ? { free: true, name: x.name, price: x.price, qty: x.line.qty } : { product_id: x.line.productId, qty: x.line.qty }),
        p_payments: payments, p_discount: disc, p_cash_received: sale.cash_received, p_customer_id: sale.customer_id, p_created_at: sale.created_at,
      } })
      return sale
    },
    voidSale(id) {
      const sale = get().sales.find(s => s.id === id)
      if (!sale || sale.voided) return
      const items = get().saleItems.filter(i => i.sale_id === id)
      set(s => ({
        sales: s.sales.map(x => x.id === id ? { ...x, voided: true } : x),
        products: s.products.map(p => { const i = items.find(i => i.product_id === p.id); return i ? { ...p, stock: p.stock + i.qty } : p }),
        customers: sale.customer_id ? s.customers.map(c => c.id === sale.customer_id ? { ...c, debt: c.debt - s.fiado.filter(f => f.sale_id === id && f.type === 'fiado').reduce((a, f) => a + f.amount, 0) } : c) : s.customers,
        fiado: s.fiado.filter(f => f.sale_id !== id),
        lastSaleId: null, screen: 'vender',
      }))
      enqueue({ rpc: 'anular_venta', args: { p_sale_id: id } })
    },

    /* ───────── productos ───────── */
    saveProduct(p) {
      const storeId = p.store_id ?? get().deviceStoreId!
      const existing = p.id ? get().products.find(x => x.id === p.id) : undefined
      if (existing) {
        const next: Product = { ...existing, ...p, icon: p.icon ?? existing.icon }
        set(s => ({ products: s.products.map(x => x.id === next.id ? next : x) }))
        // el stock NO se envía en updates: lo manejan los movimientos de stock
        enqueue(productRpc(next))
        return next.id
      }
      const prod: Product = {
        id: uid(), store_id: storeId, name: p.name, unit: p.unit ?? 'unid.', barcode: p.barcode ?? '', price: p.price, cost: p.cost ?? 0,
        stock: p.stock ?? 0, min_stock: p.min_stock ?? 0, icon: p.icon ?? guessIcon(p.name), active: true,
      }
      set(s => ({ products: [...s.products, prod] }))
      enqueue(productRpc(prod, prod.stock))
      return prod.id
    },
    importProducts(rows) {
      const storeId = get().deviceStoreId
      if (!storeId || !isBossRole(currentStaff()?.role ?? 'cashier')) return { created: 0, updated: 0 }
      const ops: NewOp[] = [], add: Product[] = [], upd = new Map<string, Product>()
      for (const r of rows) {
        if (r.status === 'nuevo') {
          const prod: Product = { id: uid(), store_id: storeId, name: r.name, unit: r.unit, barcode: r.barcode, price: r.price, cost: r.cost, stock: r.stock, min_stock: r.min, icon: guessIcon(r.name), active: true }
          add.push(prod); ops.push(productRpc(prod, prod.stock))
        } else if (r.status === 'actualiza') {
          const ex = get().products.find(x => x.id === r.existingId && x.store_id === storeId)
          if (!ex) continue
          const next: Product = { ...ex, name: r.name, price: r.price, cost: r.cost, active: true }
          upd.set(ex.id, next); ops.push(productRpc(next))
        }
      }
      if (!ops.length) return { created: 0, updated: 0 }
      set(s => ({ products: [...s.products.map(p => upd.get(p.id) ?? p), ...add] }))
      enqueue(...ops)
      return { created: add.length, updated: upd.size }
    },
    archiveProduct(id) {
      const p = get().products.find(x => x.id === id)
      if (!p) return
      set(s => ({ products: s.products.map(x => x.id === id ? { ...x, active: false } : x) }))
      enqueue(productRpc({ ...p, active: false }))
    },
    restock(productId, qty, cost, note, lot, expires) {
      const p = get().products.find(x => x.id === productId)
      if (!p || qty <= 0) return
      const c = cost && cost > 0 ? cost : null
      set(s => ({
        products: s.products.map(x => x.id === productId ? { ...x, stock: x.stock + qty, cost: c ?? x.cost } : x),
        stockMovs: [mov(p, qty, 'ingreso', note), ...s.stockMovs],
        lots: lot || expires ? [...s.lots, newLot(p, qty, lot ?? '', expires ?? null)] : s.lots,
      }))
      enqueue({ rpc: 'ingresar_stock', args: { p_id: uid(), p_product_id: productId, p_qty: qty, p_cost: c, p_note: note, p_lot: lot || null, p_expires: expires || null } })
    },
    adjustStock(productId, delta, reason, note) {
      const p = get().products.find(x => x.id === productId)
      if (!p || !delta) return 'Indica una cantidad.'
      if (!note.trim()) return 'Escribe el motivo: es obligatorio.'
      if (reason === 'merma' && delta > 0) return 'Una merma resta stock.'
      if (reason === 'ajuste' && !isBossRole(currentStaff()?.role ?? 'cashier')) return 'Solo el jefe puede hacer ajustes.'
      if (p.stock + delta < 0) return 'No puede quedar stock negativo.'
      set(s => ({
        products: s.products.map(x => x.id === productId ? { ...x, stock: x.stock + delta } : x),
        stockMovs: [mov(p, delta, reason, note.trim()), ...s.stockMovs],
        lots: delta < 0 ? consumeLots(s.lots, productId, -delta) : s.lots,
      }))
      enqueue({ rpc: 'ajustar_stock', args: { p_id: uid(), p_product_id: productId, p_delta: delta, p_reason: reason, p_note: note.trim() } })
      return null
    },

    /* ───────── traspasos ───────── */
    createTransfer({ from, to, items, note }) {
      if (!from || !to || from === to) return { error: 'Elige dos bodegas distintas.' }
      if (!items.length) return { error: 'Agrega al menos un producto.' }
      const prods = get().products
      for (const i of items) {
        const p = prods.find(x => x.id === i.productId)
        if (!p || p.store_id !== from) return { error: 'Producto inválido.' }
        if (i.qty <= 0) return { error: 'Cantidad inválida.' }
        if (p.stock < i.qty) return { error: `Stock insuficiente de ${p.name} (hay ${p.stock}).` }
      }
      const id = uid()
      const folio = Math.max(0, ...get().transfers.map(t => t.folio)) + 1
      const t: Transfer = { id, folio, from_store: from, to_store: to, status: 'enviado', note, created_by: staffName(), created_at: nowIso(), received_by: null, received_at: null }
      const tis: TransferItem[] = items.map(i => { const p = prods.find(x => x.id === i.productId)!; return { id: uid(), transfer_id: id, product_id: p.id, name: p.name, sku: p.sku ?? null, barcode: p.barcode, unit: p.unit, price: p.price, cost: p.cost, qty: i.qty } })
      set(s => {
        let lots = s.lots
        for (const i of items) lots = consumeLots(lots, i.productId, i.qty)
        return {
          transfers: [t, ...s.transfers], transferItems: [...s.transferItems, ...tis], lots,
          products: s.products.map(p => { const i = items.find(x => x.productId === p.id); return i ? { ...p, stock: p.stock - i.qty } : p }),
          stockMovs: [...tis.map(i => ({ ...mov(prods.find(p => p.id === i.product_id)!, -i.qty, 'traspaso_salida', `Guía TR-${folio}`), ref: `TR-${folio}` })), ...s.stockMovs],
        }
      })
      enqueue({ rpc: 'crear_traspaso', args: { p_id: id, p_from: from, p_to: to, p_items: items.map(i => ({ product_id: i.productId, qty: i.qty })), p_note: note } })
      return t
    },
    receiveTransfer(id) {
      const t = get().transfers.find(x => x.id === id)
      if (!t || t.status !== 'enviado') return
      const items = get().transferItems.filter(i => i.transfer_id === id)
      set(s => {
        let products = s.products
        const movs: StockMovement[] = []
        for (const i of items) {
          let dest = products.find(p => p.store_id === t.to_store && p.active && ((i.sku && p.sku === i.sku) || (i.barcode && p.barcode === i.barcode) || p.name.toLowerCase() === i.name.toLowerCase()))
          if (!dest) {
            dest = { id: uid(), store_id: t.to_store, name: i.name, unit: i.unit, barcode: i.barcode ?? '', sku: i.sku ?? '', price: i.price, cost: i.cost, stock: 0, min_stock: 0, icon: guessIcon(i.name), active: true }
            products = [...products, dest]
          }
          const d = dest
          products = products.map(p => p.id === d.id ? { ...p, stock: p.stock + i.qty } : p)
          movs.push({ ...mov(d, i.qty, 'traspaso_entrada', `Guía TR-${t.folio}`), ref: `TR-${t.folio}` })
        }
        return { products, stockMovs: [...movs, ...s.stockMovs], transfers: s.transfers.map(x => x.id === id ? { ...x, status: 'recibido' as const, received_by: staffName(), received_at: nowIso() } : x) }
      })
      enqueue({ rpc: 'recibir_traspaso', args: { p_transfer_id: id } })
    },
    cancelTransfer(id) {
      const t = get().transfers.find(x => x.id === id)
      if (!t || t.status !== 'enviado') return
      const items = get().transferItems.filter(i => i.transfer_id === id)
      set(s => ({
        products: s.products.map(p => { const i = items.find(x => x.product_id === p.id); return i ? { ...p, stock: p.stock + i.qty } : p }),
        stockMovs: [...items.filter(i => i.product_id).map(i => ({ ...mov(s.products.find(p => p.id === i.product_id)!, i.qty, 'traspaso_anulado', `Guía TR-${t.folio} anulada`), ref: `TR-${t.folio}` })), ...s.stockMovs],
        transfers: s.transfers.map(x => x.id === id ? { ...x, status: 'anulado' as const } : x),
      }))
      enqueue({ rpc: 'anular_traspaso', args: { p_transfer_id: id } })
    },

    /* ───────── compras y proveedores ───────── */
    saveSupplier(sp) {
      const ex = sp.id ? get().suppliers.find(x => x.id === sp.id) : undefined
      const next: Supplier = { id: ex?.id ?? uid(), name: sp.name, rut: sp.rut ?? ex?.rut ?? '', phone: sp.phone ?? ex?.phone ?? '', email: sp.email ?? ex?.email ?? '', payment_days: sp.payment_days ?? ex?.payment_days ?? 0, active: sp.active ?? ex?.active ?? true }
      set(s => ({ suppliers: ex ? s.suppliers.map(x => x.id === next.id ? next : x) : [...s.suppliers, next] }))
      enqueue({ rpc: 'guardar_proveedor', args: { p_id: next.id, p_name: next.name, p_rut: next.rut, p_phone: next.phone, p_email: next.email, p_payment_days: next.payment_days, p_active: next.active } })
      return next.id
    },
    savePurchase(a) {
      const ex = a.id ? get().purchases.find(x => x.id === a.id) : undefined
      const id = ex?.id ?? uid()
      const status = a.send ? 'enviada' as const : 'borrador' as const
      const po: Purchase = ex ? { ...ex, supplier_id: a.supplier_id, store_id: a.store_id, expected_on: a.expected_on, note: a.note, status }
        : { id, store_id: a.store_id, supplier_id: a.supplier_id, folio: Math.max(0, ...get().purchases.map(p => p.folio)) + 1, status, expected_on: a.expected_on, note: a.note, created_by: staffName(), created_at: nowIso() }
      const items: PurchaseItem[] = a.items.map(i => ({ id: uid(), purchase_id: id, product_id: i.product_id, qty_ordered: i.qty, qty_received: 0, unit_cost: i.unit_cost }))
      set(s => ({
        purchases: ex ? s.purchases.map(x => x.id === id ? po : x) : [po, ...s.purchases],
        purchaseItems: [...s.purchaseItems.filter(i => i.purchase_id !== id), ...items],
      }))
      enqueue({ rpc: 'guardar_compra', args: { p_id: id, p_store_id: a.store_id, p_supplier_id: a.supplier_id, p_items: a.items, p_expected_on: a.expected_on, p_note: a.note, p_send: a.send } })
      return id
    },
    sendPurchase(id) {
      set(s => ({ purchases: s.purchases.map(p => p.id === id && p.status === 'borrador' ? { ...p, status: 'enviada' as const } : p) }))
      enqueue({ rpc: 'enviar_compra', args: { p_id: id } })
    },
    cancelPurchase(id) {
      set(s => ({ purchases: s.purchases.map(p => p.id === id && p.status !== 'recibida' ? { ...p, status: 'anulada' as const } : p) }))
      enqueue({ rpc: 'anular_orden_compra', args: { p_id: id } })
    },
    receivePurchase(purchaseId, recv) {
      const po = get().purchases.find(x => x.id === purchaseId)
      if (!po || po.status === 'recibida' || po.status === 'anulada' || po.status === 'borrador') return
      const lines = recv.filter(r => r.qty > 0)
      if (!lines.length) return
      const sup = get().suppliers.find(x => x.id === po.supplier_id)
      set(s => {
        let products = s.products, lots = s.lots
        const movs: StockMovement[] = []
        let total = 0
        const purchaseItems = s.purchaseItems.map(it => {
          const r = lines.find(x => x.item_id === it.id)
          if (!r) return it
          const qty = Math.min(r.qty, it.qty_ordered - it.qty_received)
          if (qty <= 0) return it
          const p = products.find(x => x.id === it.product_id)
          if (p) {
            products = products.map(x => x.id === p.id ? { ...x, stock: x.stock + qty, cost: it.unit_cost > 0 ? it.unit_cost : x.cost } : x)
            movs.push({ ...mov(p, qty, 'compra', `Pedido #${po.folio}`), ref: `Pedido #${po.folio}` })
            if (r.lot || r.expires_on) lots = [...lots, newLot(p, qty, r.lot, r.expires_on)]
          }
          total += qty * it.unit_cost
          return { ...it, qty_received: it.qty_received + qty }
        })
        const done = purchaseItems.filter(i => i.purchase_id === purchaseId).every(i => i.qty_received >= i.qty_ordered)
        const due = new Date(); due.setDate(due.getDate() + (sup?.payment_days ?? 0))
        const payable: Payable | null = total > 0 ? { id: uid(), store_id: po.store_id, supplier_id: po.supplier_id, purchase_id: purchaseId, amount: Math.round(total), due_on: due.toISOString().slice(0, 10), paid_at: null, paid_method: null, created_at: nowIso() } : null
        return {
          products, lots, purchaseItems, stockMovs: [...movs, ...s.stockMovs], payables: payable ? [...s.payables, payable] : s.payables,
          purchases: s.purchases.map(p => p.id === purchaseId ? { ...p, status: done ? 'recibida' as const : 'parcial' as const } : p),
        }
      })
      enqueue({ rpc: 'recibir_compra', args: { p_receipt_id: uid(), p_purchase_id: purchaseId, p_items: lines } })
    },
    payPayable(id, method) {
      set(s => ({ payables: s.payables.map(p => p.id === id && !p.paid_at ? { ...p, paid_at: nowIso(), paid_method: method } : p) }))
      enqueue({ rpc: 'pagar_cuenta', args: { p_id: id, p_method: method } })
    },

    /* ───────── fiado ───────── */
    saveCustomer(c) {
      const existing = c.id ? get().customers.find(x => x.id === c.id) : undefined
      if (existing) {
        const next = { ...existing, ...c }
        set(s => ({ customers: s.customers.map(x => x.id === next.id ? next : x) }))
        enqueue({ rpc: 'guardar_cliente', args: { p_id: next.id, p_store_id: next.store_id, p_name: next.name, p_phone: next.phone, p_active: next.active, p_credit_limit: next.credit_limit ?? null } })
        return next.id
      }
      const sid = c.store_id ?? get().deviceStoreId!
      const dflt = get().stores.find(x => x.id === sid)?.cupo_fiado_defecto ?? null
      const cu: Customer = { id: uid(), store_id: sid, name: c.name, phone: c.phone ?? '', debt: 0, last_notice_at: null, active: true, credit_limit: c.credit_limit ?? dflt }
      set(s => ({ customers: [...s.customers, cu] }))
      enqueue({ rpc: 'guardar_cliente', args: { p_id: cu.id, p_store_id: cu.store_id, p_name: cu.name, p_phone: cu.phone, p_active: true, p_credit_limit: cu.credit_limit ?? null } })
      return cu.id
    },
    addFiado(customerId, amount, detail) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      if (c.credit_limit != null && c.debt + amount > c.credit_limit) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'fiado', method: null, amount, detail, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt + amount } : x) }))
      enqueue({ rpc: 'registrar_fiado', args: { p_id: mov.id, p_customer_id: customerId, p_amount: amount, p_detail: detail } })
    },
    addAbono(customerId, amount, method) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      const a = Math.min(amount, c.debt)
      if (a <= 0) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'abono', method, amount: a, detail: `Abono en ${method}`, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt - a } : x) }))
      enqueue({ rpc: 'registrar_abono', args: { p_id: mov.id, p_customer_id: customerId, p_amount: a, p_method: method } })
    },
    markNotice(customerId) {
      const at = nowIso()
      set(s => ({ customers: s.customers.map(x => x.id === customerId ? { ...x, last_notice_at: at } : x) }))
      enqueue({ rpc: 'marcar_aviso', args: { p_customer_id: customerId } })
    },

    /* ───────── caja ───────── */
    openShift(openingCash) {
      const { deviceStoreId } = get()
      if (!deviceStoreId || openShiftFor(deviceStoreId)) return
      const st = currentStaff()
      const sh: Shift = { id: uid(), store_id: deviceStoreId, staff_id: st?.id ?? null, staff_name: st?.name ?? '', opening_cash: openingCash, opened_at: nowIso(), closed_at: null, expected_cash: null, counted_cash: null, note: '' }
      set(s => ({ shifts: [...s.shifts, sh] }))
      enqueue({ rpc: 'abrir_turno', args: { p_id: sh.id, p_store_id: sh.store_id, p_opening_cash: openingCash } })
    },
    closeShift(countedCash, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh) return
      const { sales, fiado, cashMovs } = get()
      const expected = summarizeShift(sh, sales, fiado, cashMovs).expectedCash
      const closed_at = nowIso()
      set(s => ({ shifts: s.shifts.map(x => x.id === sh.id ? { ...x, closed_at, expected_cash: expected, counted_cash: countedCash, note } : x), cart: [] }))
      enqueue({ rpc: 'cerrar_turno', args: { p_shift_id: sh.id, p_counted: countedCash, p_note: note } }) // el efectivo esperado lo recalcula el servidor
    },
    addCashMovement(type, amount, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh || amount <= 0) return
      const m: CashMovement = { id: uid(), store_id: sh.store_id, shift_id: sh.id, type, amount, note, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ cashMovs: [...s.cashMovs, m] }))
      enqueue({ rpc: 'registrar_movimiento_caja', args: { p_id: m.id, p_shift_id: sh.id, p_type: type, p_amount: amount, p_note: note } })
    },

    /* ───────── administración ───────── */
    saveStoreConfig(storeId, cupoFiado) {
      set(s => ({ stores: s.stores.map(x => x.id === storeId ? { ...x, cupo_fiado_defecto: cupoFiado } : x) }))
      enqueue({ rpc: 'guardar_config_bodega', args: { p_store_id: storeId, p_cupo_fiado_defecto: cupoFiado } })
    },
    async addStore(name, comuna) {
      const id = uid()
      if (get().mode === 'cloud') return callNow('agregar_bodega', { p_id: id, p_name: name, p_comuna: comuna })
      set(s => ({ stores: [...s.stores, { id, name, comuna, active: true }] }))
      return null
    },
    async saveStaff({ id, name, role, store_id, pin, password }) {
      const existing = id ? get().staff.find(s => s.id === id) : undefined
      if (get().mode === 'cloud') {
        return callNow('guardar_integrante', { p_id: existing?.id ?? uid(), p_name: name, p_role: existing?.role ?? role, p_store_id: store_id, p_pin: pin ?? null, p_password: password ?? null })
      }
      let hash = existing?.pin_hash ?? '', salt = existing?.pin_salt ?? ''
      if (pin) {
        for (const o of get().staff) if (o.active && o.id !== existing?.id && await verifyPin(pin, o.pin_hash ?? '', o.pin_salt ?? '')) return 'Ese PIN ya lo usa otra persona. Elige otro.'
        salt = newSalt(); hash = await hashPin(pin, salt)
      }
      let phash = existing?.pass_hash, psalt = existing?.pass_salt
      if (password) { psalt = newSalt(); phash = await hashPin(password, psalt) }
      const next: Staff = { id: existing?.id ?? uid(), name, role, store_id, pin_hash: hash, pin_salt: salt, pass_hash: phash, pass_salt: psalt, active: existing?.active ?? true }
      set(s => ({ staff: existing ? s.staff.map(x => x.id === next.id ? next : x) : [...s.staff, next] }))
      return null
    },
    async deactivateStaff(id) {
      if (get().mode === 'cloud') return callNow('desactivar_integrante', { p_id: id })
      set(s => ({ staff: s.staff.map(x => x.id === id ? { ...x, active: false } : x) }))
      return null
    },
  }
})

/* ───────── persistencia local (IndexedDB) ───────── */
let saveTimer: ReturnType<typeof setTimeout> | undefined
useApp.subscribe(s => {
  if (!s.ready || s.mode === 'none') return
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    const cutoff = Date.now() - KEEP_DAYS * 86400000
    const keepSales = s.sales.filter(x => new Date(x.created_at).getTime() >= cutoff)
    const keepIds = new Set(keepSales.map(x => x.id))
    const snap: Persisted = {} as Persisted
    for (const k of DATA_KEYS) (snap as any)[k] = s[k]
    snap.sales = keepSales
    snap.saleItems = s.saleItems.filter(i => keepIds.has(i.sale_id))
    snap.outbox = s.outbox
    snap.held = s.held
    snap.salePayments = s.salePayments.filter(p => keepIds.has(p.sale_id))
    snap.stockMovs = s.stockMovs.filter(m => new Date(m.created_at).getTime() >= cutoff)
    snap.deviceStoreId = s.deviceStoreId
    snap.mode = s.mode
    void idbSet(storageKey(s.mode, s.userId), snap)
  }, 250)
})

// Selectores prácticos
/** Quien no se ha identificado con PIN en este equipo: ve solo lo de un vendedor. */
export const GUEST: Staff = { id: '', store_id: null, name: 'Equipo', role: 'cashier', active: true }
/** El «modo jefe» es una sesión de jefe con PIN; si no hay, el equipo queda en modo venta. */
export const selectStaff = (s: AppState): Staff => s.staff.find(x => x.id === s.staffId) ?? GUEST
export const selectStore = (s: AppState) => s.stores.find(x => x.id === s.deviceStoreId) ?? null
