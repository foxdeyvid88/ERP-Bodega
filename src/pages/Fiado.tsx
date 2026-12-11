import { useState } from 'react'
import { useApp, selectStore } from '../state/store'
import { Field, Icon, Sheet, toast } from '../ui/kit'
import { clp, relTime } from '../lib/format'
import type { Customer } from '../lib/types'

const COLORS = ['bg-[#E8F7F2] text-[#0B7E5E]', 'bg-[#FFF1ED] text-[#C84E31]', 'bg-[#EEF2FF] text-[#3B5BDB]', 'bg-[#FEF3C7] text-[#B45309]']
const initials = (n: string) => n.replace(/^(Sra\.|Sr\.|Doña|Don)\s+/i, '').split(' ').slice(0, 2).map(x => x[0]).join('').toUpperCase()

export default function Fiado() {
  const store = useApp(selectStore)!
  const customers = useApp(s => s.customers)
  const [q, setQ] = useState('')
  const [sel, setSel] = useState<string | null>(null)
  const [newOpen, setNewOpen] = useState(false)
  const list = customers.filter(c => c.store_id === store.id && c.active && c.name.toLowerCase().includes(q.toLowerCase())).sort((a, b) => b.debt - a.debt)
  const total = list.reduce((a, c) => a + c.debt, 0)
  const selected = customers.find(c => c.id === sel)

  return (
    <div className="px-5 pt-3 pb-8 max-w-2xl mx-auto">
      <div className="flex items-center justify-between mb-3"><h1 className="text-[28px] font-extrabold">Fiado</h1><button className="btn-primary !min-h-[44px]" onClick={() => setNewOpen(true)}><Icon name="plus" className="w-4 h-4" />Cliente</button></div>
      <div className="bodega-card p-4 mb-3 bg-bodega-ink !border-bodega-ink text-white">
        <p className="text-[13px] font-semibold text-white/70">Te deben en total</p><p className="text-[34px] font-extrabold leading-tight">{clp(total)}</p>
      </div>
      <input className="inp mb-3" placeholder="Buscar cliente" value={q} onChange={e => setQ(e.target.value)} />
      <div className="space-y-2">
        {list.map((c, i) => (
          <button key={c.id} onClick={() => setSel(c.id)} className="pressable bodega-card w-full p-3.5 flex items-center gap-3 text-left">
            <span className={`w-11 h-11 rounded-full font-extrabold flex items-center justify-center ${COLORS[i % COLORS.length]}`}>{initials(c.name)}</span>
            <span className="flex-1 min-w-0"><span className="block font-bold text-[15px] truncate">{c.name}</span><span className="block text-[12px] text-bodega-muted">{c.last_notice_at ? `Último aviso ${relTime(c.last_notice_at).toLowerCase()}` : 'Sin avisos'}</span></span>
            <span className={`font-extrabold text-[16px] ${c.debt > 0 ? 'text-bodega-coral' : 'text-bodega-greenDark'}`}>{clp(c.debt)}</span>
          </button>
        ))}
        {!list.length && <div className="bodega-card p-6 text-center text-bodega-muted font-semibold">No hay clientes con fiado.</div>}
      </div>
      {selected && <Detail c={selected} onClose={() => setSel(null)} />}
      {newOpen && <NewClient onClose={() => setNewOpen(false)} />}
    </div>
  )
}

function NewClient({ onClose }: { onClose: () => void }) {
  const [n, setN] = useState(''); const [p, setP] = useState('')
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">Cliente nuevo</h3>
      <div className="space-y-3 mb-4"><Field label="Nombre"><input className="inp" value={n} onChange={e => setN(e.target.value)} /></Field><Field label="Teléfono"><input className="inp" inputMode="tel" placeholder="+56 9 …" value={p} onChange={e => setP(e.target.value)} /></Field></div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => { if (!n.trim()) return toast('Escribe el nombre', 'coral'); useApp.getState().saveCustomer({ name: n.trim(), phone: p.trim() }); onClose() }}>Guardar</button></div>
    </Sheet>
  )
}

function Detail({ c, onClose }: { c: Customer; onClose: () => void }) {
  const allMov = useApp(s => s.fiado)
  const mov = allMov.filter(f => f.customer_id === c.id).sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
  const act = useApp.getState()
  const [mode, setMode] = useState<'hist' | 'abono' | 'fiado'>('hist')
  const [amt, setAmt] = useState(''); const [method, setMethod] = useState('efectivo'); const [detail, setDetail] = useState('')
  const n = parseInt(amt || '0', 10)

  const whatsapp = () => {
    const phone = c.phone.replace(/\D/g, '')
    const msg = `Hola ${c.name.split(' ')[0]}, te escribimos del almacén. Tu saldo pendiente de fiado es ${clp(c.debt)}. ¡Gracias por tu preferencia!`
    act.markNotice(c.id)
    window.open(`https://wa.me/${phone}?text=${encodeURIComponent(msg)}`, '_blank')
  }
  return (
    <Sheet open onClose={onClose}>
      <div className="flex items-start justify-between mb-1"><div><h3 className="text-[20px] font-extrabold">{c.name}</h3><p className="text-[13px] text-bodega-muted">{c.phone || 'Sin teléfono'}</p></div><div className="text-right"><p className="text-[12px] font-bold text-bodega-muted">Deuda</p><p className="text-[24px] font-extrabold text-bodega-coral">{clp(c.debt)}</p></div></div>
      <div className="grid grid-cols-3 gap-2 my-3">
        <button className="btn-primary !min-h-[44px] text-[13px]" onClick={() => setMode('abono')}>Abonar</button>
        <button className="btn-soft !min-h-[44px] text-[13px]" onClick={() => setMode('fiado')}>Anotar</button>
        <button className="btn-soft !min-h-[44px] text-[13px]" disabled={!c.phone || c.debt <= 0} onClick={whatsapp}><Icon name="whatsapp" className="w-4 h-4" />Avisar</button>
      </div>
      {mode === 'abono' && (
        <div className="bodega-card p-3.5 space-y-3 mb-3">
          <Field label="Monto del abono"><input className="inp !text-[18px] !font-extrabold" inputMode="numeric" autoFocus value={amt} onChange={e => setAmt(e.target.value.replace(/\D/g, ''))} /></Field>
          <div className="grid grid-cols-3 gap-1.5">{['efectivo', 'transferencia', 'tarjeta'].map(m => <button key={m} onClick={() => setMethod(m)} className={`pressable py-2 rounded-xl text-[12px] font-extrabold capitalize ${method === m ? 'bg-bodega-green text-white' : 'bg-bodega-bg'}`}>{m}</button>)}</div>
          <button className="btn-primary w-full" onClick={() => { if (!n) return toast('Ingresa un monto', 'coral'); act.addAbono(c.id, n, method); toast(`Abono de ${clp(Math.min(n, c.debt))} registrado`); setMode('hist'); setAmt('') }}>Registrar abono</button>
        </div>
      )}
      {mode === 'fiado' && (
        <div className="bodega-card p-3.5 space-y-3 mb-3">
          <Field label="Monto"><input className="inp !text-[18px] !font-extrabold" inputMode="numeric" value={amt} onChange={e => setAmt(e.target.value.replace(/\D/g, ''))} /></Field>
          <Field label="Detalle"><input className="inp" value={detail} onChange={e => setDetail(e.target.value)} placeholder="Ej: abarrotes de la semana" /></Field>
          <button className="btn-primary w-full" onClick={() => { if (!n) return toast('Ingresa un monto', 'coral'); act.addFiado(c.id, n, detail.trim() || 'Fiado manual'); toast('Fiado anotado'); setMode('hist'); setAmt(''); setDetail('') }}>Anotar fiado</button>
        </div>
      )}
      <p className="text-[12px] font-extrabold uppercase tracking-wider text-bodega-muted mb-2 flex items-center gap-1.5"><Icon name="history" className="w-4 h-4" />Historial</p>
      <div className="space-y-2 max-h-[40dvh] overflow-y-auto no-scrollbar">
        {mov.map(m => (
          <div key={m.id} className="bg-bodega-bg rounded-2xl p-3 flex justify-between gap-3">
            <div className="min-w-0"><p className="font-bold text-[13px]">{m.type === 'abono' ? 'Abono' : 'Fiado'} <span className="font-medium text-bodega-muted">· {relTime(m.created_at)}</span></p><p className="text-[12px] text-bodega-muted truncate">{m.detail}{m.staff_name ? ` · ${m.staff_name}` : ''}</p></div>
            <p className={`font-extrabold ${m.type === 'abono' ? 'text-bodega-greenDark' : 'text-bodega-coral'}`}>{m.type === 'abono' ? '−' : '+'}{clp(m.amount)}</p>
          </div>
        ))}
        {!mov.length && <p className="text-[13px] text-bodega-muted">Sin movimientos todavía.</p>}
      </div>
      <button className="btn-ghost w-full mt-3" onClick={onClose}>Cerrar</button>
    </Sheet>
  )
}
