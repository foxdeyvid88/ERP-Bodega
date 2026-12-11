import { create } from 'zustand'
import { get as idbGet, set as idbSet, del as idbDel } from 'idb-keyval'
import { supabase, cloudConfigured } from '../lib/supabase'
import { hashPin, newSalt, verifyPin } from '../lib/pin'
import { nowIso, uid } from '../lib/format'
import { guessIcon } from '../lib/icons'
import { summarizeShift } from '../lib/cash'
import { buildDemo } from './seed'
import type {
  CartLine, CashMovement, Company, Customer, FiadoMovement, Method, Product, Role, Sale, SaleItem, Shift, Staff, Store,
} from '../lib/types'

export interface Data {
  company: Company | null
  stores: Store[]
  staff: Staff[]
  products: Product[]
  customers: Customer[]
  shifts: Shift[]
  sales: Sale[]
  saleItems: SaleItem[]
  fiado: FiadoMovement[]
  cashMovs: CashMovement[]
}
const emptyData = (): Data => ({
  company: null, stores: [], staff: [], products: [], customers: [], shifts: [],
  sales: [], saleItems: [], fiado: [], cashMovs: [],
})

type Table =
  | 'stores' | 'staff' | 'products' | 'customers' | 'shifts' | 'sales' | 'sale_items'
  | 'fiado_movements' | 'cash_movements' | 'stock_movements'
export interface Op { id: string; table: Table; kind: 'insert' | 'update'; row: Record<string, any>; attempts: number }

export type Mode = 'none' | 'demo' | 'cloud'
export type Screen = 'vender' | 'cobrar' | 'lista'

interface Persisted extends Data { outbox: Op[]; deviceStoreId: string | null; mode: Mode }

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
  cart: CartLine[]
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
  loginStaff(id: string, pin: string): Promise<boolean>
  logoutStaff(): void

  // carrito
  setScreen(s: Screen): void
  addToCart(productId: string): void
  setCartQty(productId: string, qty: number): void
  clearCart(): void

  // ventas
  confirmSale(a: { method: Method; cashReceived?: number | null; customerId?: string | null }): Sale | { error: string }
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
  addStore(name: string, comuna: string): string
  saveStaff(a: { id?: string; name: string; role: Role; store_id: string | null; pin?: string }): Promise<void>
  deactivateStaff(id: string): void
}

const DATA_KEYS: (keyof Data)[] = ['company', 'stores', 'staff', 'products', 'customers', 'shifts', 'sales', 'saleItems', 'fiado', 'cashMovs']
const KEEP_DAYS = 60

const storageKey = (mode: Mode, userId: string | null) => (mode === 'demo' ? 'bodega:demo' : `bodega:cloud:${userId}`)

export const useApp = create<AppState>((set, get) => {
  /** Encola una operación y trata de enviarla. */
  const enqueue = (...ops: Omit<Op, 'id' | 'attempts'>[]) => {
    if (get().mode !== 'cloud') return
    set(s => ({ outbox: [...s.outbox, ...ops.map(o => ({ ...o, id: uid(), attempts: 0 }))] }))
    void get().flush()
  }
  const currentStaff = () => get().staff.find(s => s.id === get().staffId) ?? null
  const staffName = () => currentStaff()?.name ?? ''
  const openShiftFor = (storeId: string | null) =>
    get().shifts.find(s => s.store_id === storeId && !s.closed_at) ?? null

  return {
    ...emptyData(),
    ready: false, mode: 'none', userEmail: null, userId: null,
    online: typeof navigator === 'undefined' ? true : navigator.onLine,
    syncing: false, syncError: null, lastSyncAt: null, outbox: [], deviceStoreId: null,
    staffId: null, cart: [], screen: 'vender', lastSaleId: null,

    /* ───────── sesión ───────── */
    async init() {
      const savedMode = (localStorage.getItem('bodega:mode') as Mode | null) ?? 'none'
      if (cloudConfigured && supabase) {
        const { data } = await supabase.auth.getSession()
        const u = data.session?.user
        if (u) {
          const snap = await idbGet<Persisted>(storageKey('cloud', u.id))
          set({ ...(snap ?? emptyData()), outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: u.id, userEmail: u.email ?? null, ready: true })
          void get().pull()
          return
        }
      }
      if (savedMode === 'demo') {
        const snap = await idbGet<Persisted>(storageKey('demo', null))
        if (snap) { set({ ...snap, mode: 'demo', ready: true }); return }
      }
      set({ ready: true, mode: 'none' })
    },
    async signIn(email, password) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const { data, error } = await supabase.auth.signInWithPassword({ email, password })
      if (error || !data.user) return error?.message === 'Invalid login credentials' ? 'Correo o contraseña incorrectos.' : error?.message ?? 'No se pudo iniciar sesión.'
      localStorage.setItem('bodega:mode', 'cloud')
      const snap = await idbGet<Persisted>(storageKey('cloud', data.user.id))
      set({ ...(snap ?? emptyData()), outbox: snap?.outbox ?? [], deviceStoreId: snap?.deviceStoreId ?? null, mode: 'cloud', userId: data.user.id, userEmail: data.user.email ?? null, staffId: null })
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
      const { mode, userId } = get()
      if (mode === 'cloud' && supabase) await supabase.auth.signOut()
      if (mode === 'demo') { await idbDel(storageKey('demo', null)); localStorage.removeItem('bodega:mode') }
      void userId
      set({ ...emptyData(), mode: 'none', userEmail: null, userId: null, staffId: null, cart: [], outbox: [], deviceStoreId: null, screen: 'vender' })
    },
    async startDemo() {
      const d = await buildDemo()
      localStorage.setItem('bodega:mode', 'demo')
      set({ ...d, mode: 'demo', outbox: [], deviceStoreId: d.stores[0].id, staffId: null, cart: [], screen: 'vender' })
    },
    async createCompany({ company, store, comuna, ownerName, pin }) {
      if (!supabase) return 'Supabase aún no está configurado.'
      const storeId = uid()
      const { data, error } = await supabase.rpc('create_company', { p_company: company, p_store_id: storeId, p_store: store, p_comuna: comuna })
      if (error) return error.message
      const companyId = data as string
      const salt = newSalt()
      const owner: Staff = { id: uid(), store_id: null, name: ownerName, role: 'owner', pin_hash: await hashPin(pin, salt), pin_salt: salt, active: true }
      const { data: st } = await supabase.from('stores').select('*').eq('company_id', companyId)
      set({ company: { id: companyId, name: company }, stores: (st as Store[]) ?? [{ id: storeId, name: store, comuna, active: true }], staff: [owner], deviceStoreId: storeId })
      enqueue({ table: 'staff', kind: 'insert', row: owner })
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
          const row: Record<string, any> = { ...op.row, company_id: company.id }
          let error: { message: string; code?: string } | null = null
          try {
            if (op.kind === 'insert') ({ error } = await supabase.from(op.table).upsert(row, { onConflict: 'id', ignoreDuplicates: true }))
            else { const { id, ...rest } = row; ({ error } = await supabase.from(op.table).update(rest).eq('id', id)) }
          } catch (e: any) { error = { message: 'network ' + (e?.message ?? '') } }
          if (!error) { set(s => ({ outbox: s.outbox.filter(o => o.id !== op.id) })); continue }
          const isNetwork = error.message.startsWith('network') || /fetch/i.test(error.message)
          if (isNetwork) { set({ syncError: 'Sin conexión. Se enviará cuando vuelva internet.' }); break }
          // Error del servidor: reintenta algunas veces y luego descarta para no bloquear la cola.
          if (op.attempts >= 3) {
            console.error('Operación descartada', op, error)
            set(s => ({ outbox: s.outbox.filter(o => o.id !== op.id), syncError: `No se pudo guardar un cambio (${op.table}): ${error!.message}` }))
          } else {
            set(s => ({ outbox: s.outbox.map(o => o.id === op.id ? { ...o, attempts: o.attempts + 1 } : o), syncError: error!.message }))
          }
          break
        }
        if (get().outbox.length === 0) { set({ syncError: null }); await get().pull() }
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
          all<any>('sales', q => q.gte('created_at', since).select('*, sale_items(*)').order('created_at', { ascending: false })),
          all<FiadoMovement>('fiado_movements', q => q.order('created_at', { ascending: false })),
          all<CashMovement>('cash_movements', q => q.gte('created_at', since)),
        ])
        if (get().outbox.length) return // cambió mientras bajaba: no pisar datos locales
        const num = (v: any) => Number(v)
        const saleItems: SaleItem[] = []
        const salesClean: Sale[] = sales.map(({ sale_items, ...s }: any) => {
          for (const i of sale_items ?? []) saleItems.push({ ...i, qty: num(i.qty) })
          return s
        })
        set({
          company: companies[0] ?? null, stores, staff, customers,
          products: products.map(p => ({ ...p, stock: num(p.stock), min_stock: num(p.min_stock), barcode: p.barcode ?? '' })),
          shifts, sales: salesClean, saleItems, fiado, cashMovs, lastSyncAt: nowIso(), syncError: null,
        })
      } catch (e: any) {
        set({ syncError: e?.message ?? 'No se pudo sincronizar' })
      }
    },

    /* ───────── dispositivo / turno ───────── */
    setDeviceStore(id) { set({ deviceStoreId: id, cart: [], screen: 'vender' }) },
    async loginStaff(id, pin) {
      const s = get().staff.find(x => x.id === id && x.active)
      if (!s) return false
      const ok = await verifyPin(pin, s.pin_hash, s.pin_salt)
      if (ok) set({ staffId: id, cart: [], screen: 'vender', deviceStoreId: s.store_id ?? get().deviceStoreId ?? get().stores[0]?.id ?? null })
      return ok
    },
    logoutStaff() { set({ staffId: null, cart: [], screen: 'vender' }) },

    /* ───────── carrito ───────── */
    setScreen(screen) { set({ screen }) },
    addToCart(productId) {
      set(s => {
        const ex = s.cart.find(c => c.productId === productId)
        return { cart: ex ? s.cart.map(c => c.productId === productId ? { ...c, qty: c.qty + 1 } : c) : [...s.cart, { productId, qty: 1 }] }
      })
    },
    setCartQty(productId, qty) {
      set(s => ({ cart: qty <= 0 ? s.cart.filter(c => c.productId !== productId) : s.cart.map(c => c.productId === productId ? { ...c, qty } : c) }))
    },
    clearCart() { set({ cart: [] }) },

    /* ───────── ventas ───────── */
    confirmSale({ method, cashReceived = null, customerId = null }) {
      const { cart, products, deviceStoreId } = get()
      const shift = openShiftFor(deviceStoreId)
      if (!deviceStoreId) return { error: 'Falta elegir la bodega.' }
      if (!shift) return { error: 'Abre la caja antes de vender.' }
      if (!cart.length) return { error: 'El carrito está vacío.' }
      if (method === 'fiado' && !customerId) return { error: 'Elige un cliente para el fiado.' }
      const lines = cart.map(l => ({ l, p: products.find(p => p.id === l.productId)! })).filter(x => x.p)
      const total = lines.reduce((a, x) => a + x.p.price * x.l.qty, 0)
      if (method === 'fiado') {
        const c = get().customers.find(c => c.id === customerId)
        if (!c) return { error: 'Cliente no encontrado.' }
      }
      const sale: Sale = {
        id: uid(), store_id: deviceStoreId, shift_id: shift.id, staff_id: get().staffId, staff_name: staffName(),
        customer_id: method === 'fiado' ? customerId : null, method, total,
        cash_received: method === 'efectivo' ? cashReceived : null, voided: false, created_at: nowIso(),
      }
      const items: SaleItem[] = lines.map(({ l, p }) => ({ id: uid(), sale_id: sale.id, product_id: p.id, name: p.name, qty: l.qty, price: p.price, cost: p.cost }))
      const mov: FiadoMovement | null = method === 'fiado' ? {
        id: uid(), store_id: deviceStoreId, customer_id: customerId!, sale_id: sale.id, shift_id: shift.id, type: 'fiado', method: null,
        amount: total, detail: items.map(i => i.name).join(', '), staff_name: staffName(), created_at: sale.created_at,
      } : null
      set(s => ({
        sales: [...s.sales, sale], saleItems: [...s.saleItems, ...items],
        products: s.products.map(p => { const l = lines.find(x => x.p.id === p.id); return l ? { ...p, stock: p.stock - l.l.qty } : p }),
        fiado: mov ? [...s.fiado, mov] : s.fiado,
        customers: mov ? s.customers.map(c => c.id === customerId ? { ...c, debt: c.debt + total } : c) : s.customers,
        cart: [], lastSaleId: sale.id, screen: 'lista',
      }))
      enqueue(
        { table: 'sales', kind: 'insert', row: sale },
        ...items.map(i => ({ table: 'sale_items' as Table, kind: 'insert' as const, row: i })),
        ...(mov ? [{ table: 'fiado_movements' as Table, kind: 'insert' as const, row: mov }] : []),
      )
      return sale
    },
    voidSale(id) {
      const sale = get().sales.find(s => s.id === id)
      if (!sale || sale.voided) return
      const items = get().saleItems.filter(i => i.sale_id === id)
      set(s => ({
        sales: s.sales.map(x => x.id === id ? { ...x, voided: true } : x),
        products: s.products.map(p => { const i = items.find(i => i.product_id === p.id); return i ? { ...p, stock: p.stock + i.qty } : p }),
        customers: sale.method === 'fiado' && sale.customer_id ? s.customers.map(c => c.id === sale.customer_id ? { ...c, debt: c.debt - sale.total } : c) : s.customers,
        fiado: s.fiado.filter(f => f.sale_id !== id),
        lastSaleId: null, screen: 'vender',
      }))
      enqueue({ table: 'sales', kind: 'update', row: { id, voided: true } })
    },

    /* ───────── productos ───────── */
    saveProduct(p) {
      const storeId = p.store_id ?? get().deviceStoreId!
      const existing = p.id ? get().products.find(x => x.id === p.id) : undefined
      if (existing) {
        const next: Product = { ...existing, ...p, icon: p.icon ?? existing.icon }
        set(s => ({ products: s.products.map(x => x.id === next.id ? next : x) }))
        // el stock NO se envía en updates: lo manejan los movimientos de stock
        enqueue({ table: 'products', kind: 'update', row: { id: next.id, name: next.name, unit: next.unit, barcode: next.barcode || null, price: next.price, cost: next.cost, min_stock: next.min_stock, icon: next.icon, active: next.active } })
        return next.id
      }
      const prod: Product = {
        id: uid(), store_id: storeId, name: p.name, unit: p.unit ?? 'unid.', barcode: p.barcode ?? '', price: p.price, cost: p.cost ?? 0,
        stock: p.stock ?? 0, min_stock: p.min_stock ?? 0, icon: p.icon ?? guessIcon(p.name), active: true,
      }
      set(s => ({ products: [...s.products, prod] }))
      enqueue({ table: 'products', kind: 'insert', row: { ...prod, barcode: prod.barcode || null } })
      return prod.id
    },
    archiveProduct(id) {
      set(s => ({ products: s.products.map(p => p.id === id ? { ...p, active: false } : p) }))
      enqueue({ table: 'products', kind: 'update', row: { id, active: false } })
    },
    restock(productId, qty, cost, note) {
      const p = get().products.find(x => x.id === productId)
      if (!p || qty <= 0) return
      set(s => ({ products: s.products.map(x => x.id === productId ? { ...x, stock: x.stock + qty, cost: cost && cost > 0 ? cost : x.cost } : x) }))
      const ops: Omit<Op, 'id' | 'attempts'>[] = [{
        table: 'stock_movements', kind: 'insert',
        row: { id: uid(), store_id: p.store_id, product_id: productId, delta: qty, reason: 'ingreso', note, staff_name: staffName(), created_at: nowIso() },
      }]
      if (cost && cost > 0 && cost !== p.cost) ops.push({ table: 'products', kind: 'update', row: { id: productId, cost } })
      enqueue(...ops)
    },

    /* ───────── fiado ───────── */
    saveCustomer(c) {
      const existing = c.id ? get().customers.find(x => x.id === c.id) : undefined
      if (existing) {
        const next = { ...existing, ...c }
        set(s => ({ customers: s.customers.map(x => x.id === next.id ? next : x) }))
        enqueue({ table: 'customers', kind: 'update', row: { id: next.id, name: next.name, phone: next.phone, active: next.active } })
        return next.id
      }
      const cu: Customer = { id: uid(), store_id: c.store_id ?? get().deviceStoreId!, name: c.name, phone: c.phone ?? '', debt: 0, last_notice_at: null, active: true }
      set(s => ({ customers: [...s.customers, cu] }))
      enqueue({ table: 'customers', kind: 'insert', row: cu })
      return cu.id
    },
    addFiado(customerId, amount, detail) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'fiado', method: null, amount, detail, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt + amount } : x) }))
      enqueue({ table: 'fiado_movements', kind: 'insert', row: mov })
    },
    addAbono(customerId, amount, method) {
      const c = get().customers.find(x => x.id === customerId)
      if (!c || amount <= 0) return
      const a = Math.min(amount, c.debt)
      if (a <= 0) return
      const mov: FiadoMovement = { id: uid(), store_id: c.store_id, customer_id: customerId, sale_id: null, shift_id: openShiftFor(c.store_id)?.id ?? null, type: 'abono', method, amount: a, detail: `Abono en ${method}`, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ fiado: [...s.fiado, mov], customers: s.customers.map(x => x.id === customerId ? { ...x, debt: x.debt - a } : x) }))
      enqueue({ table: 'fiado_movements', kind: 'insert', row: mov })
    },
    markNotice(customerId) {
      const at = nowIso()
      set(s => ({ customers: s.customers.map(x => x.id === customerId ? { ...x, last_notice_at: at } : x) }))
      enqueue({ table: 'customers', kind: 'update', row: { id: customerId, last_notice_at: at } })
    },

    /* ───────── caja ───────── */
    openShift(openingCash) {
      const { deviceStoreId } = get()
      if (!deviceStoreId || openShiftFor(deviceStoreId)) return
      const st = currentStaff()
      const sh: Shift = { id: uid(), store_id: deviceStoreId, staff_id: st?.id ?? null, staff_name: st?.name ?? '', opening_cash: openingCash, opened_at: nowIso(), closed_at: null, expected_cash: null, counted_cash: null, note: '' }
      set(s => ({ shifts: [...s.shifts, sh] }))
      enqueue({ table: 'shifts', kind: 'insert', row: sh })
    },
    closeShift(countedCash, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh) return
      const { sales, fiado, cashMovs } = get()
      const expected = summarizeShift(sh, sales, fiado, cashMovs).expectedCash
      const closed_at = nowIso()
      set(s => ({ shifts: s.shifts.map(x => x.id === sh.id ? { ...x, closed_at, expected_cash: expected, counted_cash: countedCash, note } : x), cart: [] }))
      enqueue({ table: 'shifts', kind: 'update', row: { id: sh.id, closed_at, expected_cash: expected, counted_cash: countedCash, note } })
    },
    addCashMovement(type, amount, note) {
      const sh = openShiftFor(get().deviceStoreId)
      if (!sh || amount <= 0) return
      const m: CashMovement = { id: uid(), store_id: sh.store_id, shift_id: sh.id, type, amount, note, staff_name: staffName(), created_at: nowIso() }
      set(s => ({ cashMovs: [...s.cashMovs, m] }))
      enqueue({ table: 'cash_movements', kind: 'insert', row: m })
    },

    /* ───────── administración ───────── */
    addStore(name, comuna) {
      const st: Store = { id: uid(), name, comuna, active: true }
      set(s => ({ stores: [...s.stores, st] }))
      enqueue({ table: 'stores', kind: 'insert', row: st })
      return st.id
    },
    async saveStaff({ id, name, role, store_id, pin }) {
      const existing = id ? get().staff.find(s => s.id === id) : undefined
      let hash = existing?.pin_hash ?? '', salt = existing?.pin_salt ?? ''
      if (pin) { salt = newSalt(); hash = await hashPin(pin, salt) }
      const next: Staff = { id: existing?.id ?? uid(), name, role, store_id, pin_hash: hash, pin_salt: salt, active: existing?.active ?? true }
      set(s => ({ staff: existing ? s.staff.map(x => x.id === next.id ? next : x) : [...s.staff, next] }))
      if (existing) {
        const { id: _i, ...rest } = next as any
        enqueue({ table: 'staff', kind: 'update', row: { id: next.id, ...rest } })
      } else enqueue({ table: 'staff', kind: 'insert', row: next })
    },
    deactivateStaff(id) {
      set(s => ({ staff: s.staff.map(x => x.id === id ? { ...x, active: false } : x) }))
      enqueue({ table: 'staff', kind: 'update', row: { id, active: false } })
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
    snap.deviceStoreId = s.deviceStoreId
    snap.mode = s.mode
    void idbSet(storageKey(s.mode, s.userId), snap)
  }, 250)
})

// Selectores prácticos
export const selectStaff = (s: AppState) => s.staff.find(x => x.id === s.staffId) ?? null
export const selectStore = (s: AppState) => s.stores.find(x => x.id === s.deviceStoreId) ?? null
