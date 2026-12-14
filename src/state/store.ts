import { create } from 'zustand'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { supabase, cloudConfigured } from '../lib/supabase'
import { hashPin, newSalt, verifyPin } from '../lib/pin'
import { friendlyError, isNetworkError } from '../lib/errors'
import { nowIso, uid } from '../lib/format'
import { guessIcon } from '../lib/icons'
import { summarizeShift } from '../lib/cash'
import { buildDemo } from './seed'
import type {
  CartLine, CashMovement, Company, Customer, Discount, FiadoMovement, HeldSale, Method, Product, Role, Sale, SaleItem, SalePayment, Shift, Staff, Store,
} from '../lib/types'
import { checkPayments, discountAmount, maxDiscount, priceLines, subtotalOf, type Pay } from '../lib/pos'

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
}
const emptyData = (): Data => ({
  company: null, stores: [], staff: [], products: [], customers: [], shifts: [],
  sales: [], saleItems: [], salePayments: [], fiado: [], cashMovs: [],
})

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
  createCompany(a: { company: string; store: string; comuna: string; ownerName: string; pin: string }): Promise<string | null>

  // sync
  pull(): Promise<void>
  flush(): Promise<void>
  setOnline(v: boolean): void

  // dispositivo y turno de usuario
  setDeviceStore(id: string): void
  loginStaff(id: string, pin: string): Promise<string | null>
  logoutStaff(): void

  // carrito
  setScreen(s: Screen): void
  addToCart(productId: string): void
  addFreeLine(name: string, price: number): void
  setCartQty(key: string, qty: number): void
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
  archiveProduct(id: string): void
  restock(productId: string, qty: number, cost: number | null, note: string): void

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
  addStore(name: string, comuna: string): Promise<string | null>
  saveStaff(a: { id?: string; name: string; role: Role; store_id: string | null; pin?: string }): Promise<string | null>
  deactivateStaff(id: string): Promise<string | null>
}

const DATA_KEYS: (keyof Data)[] = ['company', 'stores', 'staff', 'products', 'customers', 'shifts', 'sales', 'saleItems', 'salePayments', 'fiado', 'cashMovs']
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
  const productRpc = (p: Product, initialStock = 0): NewOp => ({ rpc: 'save_product', args: {
    p_id: p.id, p_store_id: p.store_id, p_name: p.name, p_unit: p.unit, p_barcode: p.barcode || null, p_price: p.price, p_cost: p.cost,
    p_min_stock: p.min_stock, p_icon: p.icon, p_active: p.active, p_initial_stock: initialStock, p_sku: p.sku || null,
  } })
  const openShiftFor = (storeId: string | null) =>
    get().shifts.find(s => s.store_id === storeId && !s.closed_at) ?? null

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
          set({ ...(snap ?? emptyData()), held: snap?.held ?? [], outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: u.id, userEmail: u.email ?? null, ready: true,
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
      set({ ...(snap ?? emptyData()), outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: data.user.id, userEmail: data.user.email ?? null, staffId: null, token: null, tokenExp: null })
      await get().pull()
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
      if (mode === 'cloud' && supabase) { if (token) await supabase.rpc('staff_logout', { p_token: token }); await supabase.auth.signOut() }
      if (mode === 'demo') { await idbDel(storageKey('demo', null)); localStorage.removeItem('bodega:mode') }
      void userId
      set({ ...emptyData(), mode: 'none', userEmail: null, userId: null, staffId: null, token: null, tokenExp: null, cart: [], outbox: [], deviceStoreId: null, screen: 'vender' })
    },
    async startDemo() {
      const d = await buildDemo()
      localStorage.setItem('bodega:mode', 'demo')
      set({ ...d, mode: 'demo', outbox: [], deviceStoreId: d.stores[0].id, staffId: null, cart: [], screen: 'vender' })
    },
    async createCompany({ company, store, comuna, ownerName, pin }) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const { error } = await supabase.rpc('create_company', { p_company: company, p_store_id: uid(), p_store: store, p_comuna: comuna, p_owner_name: ownerName, p_owner_pin: pin })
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
        const { data: prof } = await sb.from('profiles').select('company_id').maybeSingle()
        if (!prof) { set({ ready: true }); return } // cuenta nueva: falta crear empresa
        const [companies, stores, staff, products, customers, shifts, sales, fiado, cashMovs] = await Promise.all([
          all<Company>('companies'), all<Store>('stores'), all<Staff>('staff'), all<Product>('products'), all<Customer>('customers'),
          all<Shift>('shifts', q => q.gte('opened_at', since).order('opened_at', { ascending: false })),
          all<any>('sales', q => q.gte('created_at', since).select('*, sale_items(*), sale_payments(*)').order('created_at', { ascending: false })),
          all<FiadoMovement>('fiado_movements', q => q.order('created_at', { ascending: false })),
          all<CashMovement>('cash_movements', q => q.gte('created_at', since)),
        ])
        if (get().outbox.length) return // cambió mientras bajaba: no pisar datos locales
        const num = (v: any) => Number(v)
        const saleItems: SaleItem[] = [], salePayments: SalePayment[] = []
        const salesClean: Sale[] = sales.map(({ sale_items, sale_payments, ...s }: any) => {
          for (const i of sale_items ?? []) saleItems.push({ ...i, qty: num(i.qty) })
          for (const p of sale_payments ?? []) salePayments.push(p)
          return s
        })
        set({
          company: companies[0] ?? null, stores, staff, customers: customers.map(c => ({ ...c, debt: num(c.debt), credit_limit: c.credit_limit == null ? null : num(c.credit_limit) })),
          products: products.map(p => ({ ...p, stock: num(p.stock), min_stock: num(p.min_stock), barcode: p.barcode ?? '', sku: p.sku ?? '' })),
          shifts, sales: salesClean, saleItems, salePayments, fiado, cashMovs, lastSyncAt: nowIso(), syncError: null,
        })
      } catch (e: any) {
        set({ syncError: e?.message ?? 'No se pudo sincronizar' })
      }
    },

    /* ───────── dispositivo / turno ───────── */
    setDeviceStore(id) { set({ deviceStoreId: id, cart: [], screen: 'vender' }) },
    async loginStaff(id, pin) {
      const s = get().staff.find(x => x.id === id && x.active)
      if (!s) return 'Usuario no encontrado.'
      if (get().mode === 'demo') {
        const ok = await verifyPin(pin, s.pin_hash ?? '', s.pin_salt ?? '')
        if (!ok) return 'PIN incorrecto, intenta de nuevo.'
        set({ staffId: id, cart: [], screen: 'vender', deviceStoreId: s.store_id ?? get().deviceStoreId ?? get().stores[0]?.id ?? null })
        return null
      }
      // Nube: el PIN lo verifica el servidor (con bloqueo por intentos). Se necesita internet para iniciar turno.
      if (!supabase || !navigator.onLine) return 'Necesitas internet para iniciar tu turno.'
      const { data, error } = await supabase.rpc('staff_login', { p_staff_id: id, p_pin: pin, p_store_id: get().deviceStoreId })
      if (error) return friendlyError(error.message)
      const r = data as { ok: boolean; error?: string; left?: number; token?: string; store_id?: string | null; expires_at?: string }
      if (!r.ok) return r.error === 'bloqueado' ? 'Demasiados intentos. Espera 5 minutos o pide ayuda al dueño.' : `PIN incorrecto${r.left ? ` (te quedan ${r.left} intentos)` : ''}.`
      set({ staffId: id, token: r.token!, tokenExp: r.expires_at ?? null, cart: [], screen: 'vender', deviceStoreId: r.store_id ?? get().deviceStoreId })
      return null
    },
    logoutStaff() {
      const { mode, token } = get()
      if (mode === 'cloud' && token && supabase && navigator.onLine) void supabase.rpc('staff_logout', { p_token: token })
      set({ staffId: null, token: null, tokenExp: null, cart: [], screen: 'vender' })
    },

    /* ───────── carrito ───────── */
    setScreen(screen) { set({ screen }) },
    addToCart(productId) {
      set(s => {
        const ex = s.cart.find(c => c.productId === productId)
        return { cart: ex ? s.cart.map(c => c.key === ex.key ? { ...c, qty: c.qty + 1 } : c) : [...s.cart, { key: productId, productId, qty: 1 }] }
      })
    },
    addFreeLine(name, price) {
      if (!(price > 0)) return
      set(s => ({ cart: [...s.cart, { key: uid(), qty: 1, free: { name: name.trim() || 'Monto libre', price: Math.round(price) } }] }))
    },
    setCartQty(key, qty) {
      set(s => ({ cart: qty <= 0 ? s.cart.filter(c => c.key !== key) : s.cart.map(c => c.key === key ? { ...c, qty } : c) }))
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
      enqueue({ rpc: 'create_sale', args: {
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
      enqueue({ rpc: 'void_sale', args: { p_sale_id: id } })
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
    archiveProduct(id) {
      const p = get().products.find(x => x.id === id)
      if (!p) return
      set(s => ({ products: s.products.map(x => x.id === id ? { ...x, active: false } : x) }))
      enqueue(productRpc({ ...p, active: false }))
    },
    restock(productId, qty, cost, note) {
      const p = get().products.find(x => x.id === productId)
      if (!p || qty <= 0) return
      set(s => ({ products: s.products.map(x => x.id === productId ? { ...x, stock: x.stock + qty, cost: cost && cost > 0 ? cost : x.cost } : x) }))
      enqueue({ rpc: 'restock', args: { p_id: uid(), p_product_id: productId, p_qty: qty, p_cost: cost && cost > 0 ? cost : null, p_note: note } })
    },

    /* ───────── fiado ───────── */
    saveCustomer(c) {
      const existing = c.id ? get().customers.find(x => x.id === c.id) : undefined
      if (existing) {
        const next = { ...existing, ...c }
        set(s => ({ customers: s.customers.map(x => x.id === next.id ? next : x) }))
        enqueue({ rpc: 'save_customer', args: { p_id: next.id, p_store_id: next.store_id, p_name: next.name, p_phone: next.phone, p_active: next.active, p_credit_limit: next.credit_limit ?? null } })
        return next.id
      }
      const cu: Customer = { id: uid(), store_id: c.store_id ?? get().deviceStoreId!, name: c.name, phone: c.phone ?? '', debt: 0, last_notice_at: null, active: true }
      set(s => ({ customers: [...s.customers, cu] }))
      enqueue({ rpc: 'save_customer', args: { p_id: cu.id, p_store_id: cu.store_id, p_name: cu.name, p_phone: cu.phone, p_active: true, p_credit_limit: null } })
      return cu.id
    },
    addFiado(customerId, amount, detail) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      if (c.credit_limit != null && c.debt + amount > c.credit_limit) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'fiado', method: null, amount, detail, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt + amount } : x) }))
      enqueue({ rpc: 'add_fiado', args: { p_id: mov.id, p_customer_id: customerId, p_amount: amount, p_detail: detail } })
    },
    addAbono(customerId, amount, method) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      const a = Math.min(amount, c.debt)
      if (a <= 0) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'abono', method, amount: a, detail: `Abono en ${method}`, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt - a } : x) }))
      enqueue({ rpc: 'add_abono', args: { p_id: mov.id, p_customer_id: customerId, p_amount: a, p_method: method } })
    },
    markNotice(customerId) {
      const at = nowIso()
      set(s => ({ customers: s.customers.map(x => x.id === customerId ? { ...x, last_notice_at: at } : x) }))
      enqueue({ rpc: 'mark_notice', args: { p_customer_id: customerId } })
    },

    /* ───────── caja ───────── */
    openShift(openingCash) {
      const { deviceStoreId } = get()
      if (!deviceStoreId || openShiftFor(deviceStoreId)) return
      const st = currentStaff()
      const sh: Shift = { id: uid(), store_id: deviceStoreId, staff_id: st?.id ?? null, staff_name: st?.name ?? '', opening_cash: openingCash, opened_at: nowIso(), closed_at: null, expected_cash: null, counted_cash: null, note: '' }
      set(s => ({ shifts: [...s.shifts, sh] }))
      enqueue({ rpc: 'open_shift', args: { p_id: sh.id, p_store_id: sh.store_id, p_opening_cash: openingCash } })
    },
    closeShift(countedCash, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh) return
      const { sales, fiado, cashMovs } = get()
      const expected = summarizeShift(sh, sales, fiado, cashMovs).expectedCash
      const closed_at = nowIso()
      set(s => ({ shifts: s.shifts.map(x => x.id === sh.id ? { ...x, closed_at, expected_cash: expected, counted_cash: countedCash, note } : x), cart: [] }))
      enqueue({ rpc: 'close_shift', args: { p_shift_id: sh.id, p_counted: countedCash, p_note: note } }) // el efectivo esperado lo recalcula el servidor
    },
    addCashMovement(type, amount, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh || amount <= 0) return
      const m: CashMovement = { id: uid(), store_id: sh.store_id, shift_id: sh.id, type, amount, note, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ cashMovs: [...s.cashMovs, m] }))
      enqueue({ rpc: 'add_cash_movement', args: { p_id: m.id, p_shift_id: sh.id, p_type: type, p_amount: amount, p_note: note } })
    },

    /* ───────── administración ───────── */
    async addStore(name, comuna) {
      const id = uid()
      if (get().mode === 'cloud') return callNow('add_store', { p_id: id, p_name: name, p_comuna: comuna })
      set(s => ({ stores: [...s.stores, { id, name, comuna, active: true }] }))
      return null
    },
    async saveStaff({ id, name, role, store_id, pin }) {
      const existing = id ? get().staff.find(s => s.id === id) : undefined
      if (get().mode === 'cloud') {
        return callNow('save_staff', { p_id: existing?.id ?? uid(), p_name: name, p_role: existing?.role ?? role, p_store_id: store_id, p_pin: pin ?? null })
      }
      let hash = existing?.pin_hash ?? '', salt = existing?.pin_salt ?? ''
      if (pin) { salt = newSalt(); hash = await hashPin(pin, salt) }
      const next: Staff = { id: existing?.id ?? uid(), name, role, store_id, pin_hash: hash, pin_salt: salt, active: existing?.active ?? true }
      set(s => ({ staff: existing ? s.staff.map(x => x.id === next.id ? next : x) : [...s.staff, next] }))
      return null
    },
    async deactivateStaff(id) {
      if (get().mode === 'cloud') return callNow('deactivate_staff', { p_id: id })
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
    snap.deviceStoreId = s.deviceStoreId
    if (s.mode === 'cloud') { snap.staffId = s.staffId; snap.token = s.token; snap.tokenExp = s.tokenExp }
    snap.mode = s.mode
    void idbSet(storageKey(s.mode, s.userId), snap)
  }, 250)
})

// Selectores prácticos
export const selectStaff = (s: AppState) => s.staff.find(x => x.id === s.staffId) ?? null
export const selectStore = (s: AppState) => s.stores.find(x => x.id === s.deviceStoreId) ?? null
