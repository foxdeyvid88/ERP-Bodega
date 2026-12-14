import { useMemo } from 'react'
import { useApp, selectStore } from '../state/store'
import { Sheet, toast } from './kit'
import { clp, folio, qtyLabel } from '../lib/format'
import { paymentsOf } from '../lib/cash'
import { METHOD_LABEL, type Sale } from '../lib/types'

/** Comprobante interno de una venta: se puede imprimir o compartir (también de ventas pasadas, por si el cliente lo pide después). */
export function ReceiptSheet({ sale, open, onClose }: { sale: Sale; open: boolean; onClose: () => void }) {
  const allItems = useApp(s => s.saleItems), allPays = useApp(s => s.salePayments)
  const customer = useApp(s => s.customers.find(c => c.id === sale.customer_id))
  const store = useApp(selectStore)!
  const company = useApp(s => s.company)
  const items = useMemo(() => allItems.filter(i => i.sale_id === sale.id), [allItems, sale.id])
  const pays = paymentsOf(sale, allPays)
  const receiptText = [
    `${company?.name ?? 'SYNTECH Bodega'} · ${store.name}`, `Comprobante interno N° ${folio(sale.id)}`, new Date(sale.created_at).toLocaleString('es-CL'),
    ...items.map(i => `${qtyLabel(i.qty)} x ${i.name}  ${clp(i.price * i.qty)}`),
    ...(sale.discount ? [`Descuento -${clp(sale.discount)}`] : []), `TOTAL ${clp(sale.total)}`, 'Sin validez tributaria',
  ].join('\n')
  return (
    <Sheet open={open} onClose={onClose}>
      <div id="receipt" className="font-mono text-[13px] text-midnight">
        <p className="text-center font-extrabold text-[15px]">{company?.name}</p>
        <p className="text-center">{store.name}{store.comuna ? ` · ${store.comuna}` : ''}</p>
        <p className="text-center mt-1">Comprobante interno N° {folio(sale.id)}</p>
        <p className="text-center">{new Date(sale.created_at).toLocaleString('es-CL')}</p>
        {sale.voided && <p className="text-center font-extrabold mt-1">*** VENTA ANULADA ***</p>}
        <hr className="my-2 border-dashed border-muted" />
        {items.map(i => <div key={i.id} className="flex justify-between gap-2"><span>{qtyLabel(i.qty)} x {i.name}</span><span>{clp(i.price * i.qty)}</span></div>)}
        <hr className="my-2 border-dashed border-muted" />
        {sale.discount ? <div className="flex justify-between"><span>Descuento</span><span>-{clp(sale.discount)}</span></div> : null}
        <div className="flex justify-between font-extrabold text-[15px]"><span>TOTAL</span><span>{clp(sale.total)}</span></div>
        {pays.map(p => <div key={p.method} className="flex justify-between"><span>{METHOD_LABEL[p.method]}{p.method === 'fiado' && customer ? ` (${customer.name})` : ''}</span><span>{clp(p.amount)}</span></div>)}
        <p>Atendió: {sale.staff_name}</p>
        <p className="text-center mt-2 text-[11px]">Documento interno sin validez tributaria. No reemplaza la boleta electrónica del SII.</p>
      </div>
      <div className="grid grid-cols-2 gap-2.5 mt-4 no-print">
        <button className="btn-soft" onClick={() => window.print()}>Imprimir</button>
        <button className="btn-primary" onClick={async () => { try { await navigator.share({ text: receiptText }) } catch { await navigator.clipboard?.writeText(receiptText); toast('Comprobante copiado') } }}>Compartir</button>
      </div>
    </Sheet>
  )
}
