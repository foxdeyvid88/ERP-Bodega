import { hashPin, newSalt } from '../lib/pin'
import { guessIcon } from '../lib/icons'
import { uid } from '../lib/format'
import type { Data } from './store'
import type { Customer, FiadoMovement, Lot, Method, Payable, Product, Purchase, PurchaseItem, Sale, SalePayment, SaleItem, Shift, StockMovement, Supplier } from '../lib/types'

// RNG determinista para que el demo sea estable
function rng(seed: number) { return () => ((seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296) }

const makeSku = (name: string, n: number) => `${name.normalize('NFD').replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase()}-${String(n).padStart(3, '0')}`

export async function buildDemo(): Promise<Data> {
  const r = rng(42)
  const company = { id: uid(), name: 'Almacén Doña Rosa' }
  const centro = { id: uid(), name: 'Almacén Doña Rosa · Centro', comuna: 'Santiago Centro', active: true }
  const norte = { id: uid(), name: 'Bodega Plaza Norte', comuna: 'Huechuraba', active: true }
  const mk = async (name: string, role: 'owner' | 'cashier', pin: string, store_id: string | null, password?: string) => {
    const salt = newSalt(), psalt = newSalt()
    return { id: uid(), store_id, name, role, pin_hash: await hashPin(pin, salt), pin_salt: salt, ...(password ? { pass_hash: await hashPin(password, psalt), pass_salt: psalt } : {}), active: true } as const
  }
  const staff = [
    await mk('Doña Rosa', 'owner', '1234', null, 'jefe1234'),
    await mk('Matías', 'cashier', '1111', centro.id),
    await mk('Camila', 'cashier', '2222', norte.id),
  ]
  const catalog: [string, string, number, number, number, number][] = [
    ['Pan amasado', 'kg', 2400, 1350, 18, 5], ['Leche entera 1 L', 'unid.', 1190, 820, 14, 6],
    ['Huevos docena', 'unid.', 3990, 2950, 9, 5], ['Bebida cola 1,5 L', 'unid.', 1990, 1320, 3, 6],
    ['Arroz 1 kg', 'unid.', 1490, 980, 22, 6], ['Aceite 1 L', 'unid.', 2990, 2150, 11, 5],
    ['Azúcar 1 kg', 'unid.', 1350, 910, 15, 5], ['Café tarro 170 g', 'unid.', 4290, 3100, 0, 4],
  ]
  const products: Product[] = []
  let bc = 78010010001
  for (const st of [centro, norte])
    catalog.forEach(([name, unit, price, cost, stock, min]) => products.push({
      id: uid(), store_id: st.id, name, unit, barcode: String(bc++), sku: makeSku(name, products.length + 1), price, cost,
      stock: st === norte ? stock + 4 : stock, min_stock: min, icon: guessIcon(name), active: true,
    }))

  const customers: Customer[] = [
    { id: uid(), store_id: centro.id, name: 'Juan Pérez', phone: '+56981234567', debt: 0, last_notice_at: null, active: true, credit_limit: 60000 },
    { id: uid(), store_id: centro.id, name: 'Sra. Marta Gómez', phone: '+56976543210', debt: 0, last_notice_at: null, active: true },
    { id: uid(), store_id: centro.id, name: 'Carlos Soto', phone: '+56965432198', debt: 0, last_notice_at: null, active: true, credit_limit: 40000 },
    { id: uid(), store_id: norte.id, name: 'Sra. Elena Vargas', phone: '+56954321098', debt: 0, last_notice_at: null, active: true },
  ]

  // 14 días de historial
  const sales: Sale[] = [], saleItems: SaleItem[] = [], fiado: FiadoMovement[] = [], shifts: Shift[] = []
  const methods: Method[] = ['efectivo', 'efectivo', 'efectivo', 'tarjeta', 'transferencia', 'fiado']
  const now = Date.now()
  for (const st of [centro, norte]) {
    const cashier = staff.find(s => s.store_id === st.id)!
    for (let d = 13; d >= 0; d--) {
      const base = new Date(now - d * 86400000); base.setHours(9, 0, 0, 0)
      const shift: Shift = {
        id: uid(), store_id: st.id, staff_id: cashier.id, staff_name: cashier.name, opening_cash: 20000,
        opened_at: base.toISOString(), closed_at: null, expected_cash: null, counted_cash: null, note: '',
      }
      const sp = products.filter(p => p.store_id === st.id)
      const nSales = 10 + Math.floor(r() * 12)
      let cash = 20000
      for (let i = 0; i < nSales; i++) {
        const at = new Date(Math.min(now - 60000, base.getTime() + Math.floor(r() * 12 * 3600000)))
        const method = methods[Math.floor(r() * methods.length)]
        const id = uid()
        let total = 0
        const nItems = 1 + Math.floor(r() * 3)
        for (let k = 0; k < nItems; k++) {
          const p = sp[Math.floor(r() * sp.length)], qty = 1 + Math.floor(r() * 2)
          total += p.price * qty
          saleItems.push({ id: uid(), sale_id: id, product_id: p.id, name: p.name, qty, price: p.price, cost: p.cost })
        }
        const customer = method === 'fiado' ? customers.find(c => c.store_id === st.id) ?? null : null
        sales.push({
          id, store_id: st.id, shift_id: shift.id, staff_id: cashier.id, staff_name: cashier.name,
          customer_id: customer?.id ?? null, method: customer ? 'fiado' : method === 'fiado' ? 'efectivo' : method,
          total, cash_received: null, voided: false, created_at: at.toISOString(),
        })
        const last = sales[sales.length - 1]
        if (last.method === 'efectivo') cash += total
      }
      if (d > 0) {
        const close = new Date(base.getTime() + 12 * 3600000)
        shift.closed_at = close.toISOString(); shift.expected_cash = cash
        shift.counted_cash = cash + (d % 4 === 0 ? -500 : 0)
      }
      shifts.push(shift)
    }
  }
  // Deuda coherente con los fiados del historial
  for (const s of sales) if (s.method === 'fiado' && s.customer_id) {
    const c = customers.find(x => x.id === s.customer_id)!
    c.debt += s.total
    fiado.push({ id: uid(), store_id: s.store_id, customer_id: c.id, sale_id: s.id, shift_id: s.shift_id, type: 'fiado', method: null, amount: s.total, detail: 'Venta fiada', staff_name: s.staff_name, created_at: s.created_at })
  }
  const salePayments: SalePayment[] = sales.map(x => ({ id: uid(), sale_id: x.id, method: x.method as Method, amount: x.total }))

  // Inventario: proveedores, lotes con vencimiento, una orden por llegar y una cuenta por pagar
  const day = (n: number) => new Date(now + n * 86400000).toISOString()
  const ymd = (n: number) => day(n).slice(0, 10)
  const suppliers: Supplier[] = [
    { id: uid(), name: 'Distribuidora Andes', rut: '76.123.456-7', phone: '+56222334455', email: 'ventas@andes.cl', payment_days: 30, active: true },
    { id: uid(), name: 'Lácteos del Sur', rut: '77.987.654-3', phone: '+56226667788', email: '', payment_days: 7, active: true },
  ]
  const cp = (name: string) => products.find(p => p.store_id === centro.id && p.name === name)!
  const lots: Lot[] = []
  const addLot = (p: Product, code: string, qty: number, exp: number | null) =>
    lots.push({ id: uid(), store_id: p.store_id, product_id: p.id, lot_code: code, expires_on: exp == null ? null : ymd(exp), qty_initial: qty, qty_remaining: qty, received_at: day(-20) })
  addLot(cp('Leche entera 1 L'), 'L-2211', 6, 5); addLot(cp('Leche entera 1 L'), 'L-2301', 8, 40)
  addLot(cp('Huevos docena'), 'H-118', 9, 12); addLot(cp('Pan amasado'), 'P-01', 18, 2)
  const aceite = cp('Aceite 1 L'), cafe = cp('Café tarro 170 g'), cola = cp('Bebida cola 1,5 L')
  const po: Purchase = { id: uid(), store_id: centro.id, supplier_id: suppliers[0].id, folio: 1, status: 'enviada', expected_on: ymd(1), note: 'Reposición semanal', created_by: 'Doña Rosa', created_at: day(-3) }
  const purchaseItems: PurchaseItem[] = [
    { id: uid(), purchase_id: po.id, product_id: cafe.id, qty_ordered: 12, qty_received: 0, unit_cost: 3100 },
    { id: uid(), purchase_id: po.id, product_id: cola.id, qty_ordered: 24, qty_received: 0, unit_cost: 1320 },
  ]
  const payables: Payable[] = [{ id: uid(), store_id: centro.id, supplier_id: suppliers[1].id, purchase_id: null, amount: 48600, due_on: ymd(4), paid_at: null, paid_method: null, created_at: day(-3) }]
  const stockMovs: StockMovement[] = [
    { id: uid(), store_id: centro.id, product_id: aceite.id, delta: 12, reason: 'ingreso', note: 'Ingreso inicial', staff_name: 'Doña Rosa', created_at: day(-10), ref: null },
    { id: uid(), store_id: centro.id, product_id: cola.id, delta: -2, reason: 'merma', note: 'Botellas rotas', staff_name: 'Matías', created_at: day(-4), ref: null },
  ]
  return { company, stores: [centro, norte], staff: staff as any, products, customers, shifts, sales, saleItems, salePayments, fiado, cashMovs: [], suppliers, lots, transfers: [], transferItems: [], purchases: [po], purchaseItems, payables, stockMovs }
}
