import { useState } from 'react'
import { useApp, selectStore } from '../state/store'
import { Field, Icon, Sheet, toast } from '../ui/kit'
import { withPin } from '../ui/PinGate'
import { clp, relTime } from '../lib/format'
import { summarizeShift } from '../lib/cash'

export default function Caja() {
  const store = useApp(selectStore)!
  const shifts = useApp(s => s.shifts)
  const sales = useApp(s => s.sales)
  const fiado = useApp(s => s.fiado)
  const movs = useApp(s => s.cashMovs)
  const act = useApp.getState()
  const open = shifts.find(s => s.store_id === store.id && !s.closed_at)
  const [openAmt, setOpenAmt] = useState('20000')
  const [mv, setMv] = useState<null | 'retiro' | 'gasto' | 'ingreso'>(null)
  const [closing, setClosing] = useState(false)
  const sum = open ? summarizeShift(open, sales, fiado, movs) : null
  const history = shifts.filter(s => s.store_id === store.id && s.closed_at).sort((a, b) => (b.closed_at! > a.closed_at! ? 1 : -1)).slice(0, 10)

  return (
    <div className="px-5 pt-3 pb-8 max-w-2xl mx-auto">
      <h1 className="text-[28px] font-extrabold mb-3">Caja</h1>
      {!open ? (
        <div className="bodega-card p-5 space-y-3">
          <p className="font-extrabold text-[18px]">La caja está cerrada</p>
          <p className="text-[13px] text-muted">Cuenta el efectivo con que parte el turno y ábrela para poder cobrar.</p>
          <Field label="Efectivo inicial en caja"><input className="inp !text-[20px] !font-extrabold" inputMode="numeric" value={openAmt} onChange={e => setOpenAmt(e.target.value.replace(/\D/g, ''))} /></Field>
          <button className="btn-primary w-full" onClick={() => { withPin(() => { act.openShift(parseInt(openAmt || '0', 10)); toast('Caja abierta') }, { title: 'PIN para abrir la caja' }) }}>Abrir caja</button>
        </div>
      ) : sum && (
        <>
          <div className="bodega-card p-4 mb-3">
            <div className="flex justify-between items-start"><div><p className="text-[12px] font-bold text-electric uppercase tracking-wider">Turno abierto</p><p className="text-[13px] text-muted">{open.staff_name} · desde {relTime(open.opened_at)}</p></div><span className="text-[12px] font-bold bg-electricSoft text-electricDark px-2.5 py-1 rounded-full">{sum.salesCount} ventas</span></div>
            <p className="text-[13px] font-semibold text-muted mt-3">Efectivo esperado en caja</p>
            <p className="text-[34px] font-extrabold leading-tight">{clp(sum.expectedCash)}</p>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 text-[13px]">
              {([['Apertura', open.opening_cash], ['Ventas efectivo', sum.cashSales], ['Tarjeta', sum.cardSales], ['Transferencia', sum.transferSales], ['Fiado', sum.fiadoSales], ['Abonos efectivo', sum.cashAbonos], ['Retiros y gastos', -(sum.retiros + sum.gastos)]] as [string, number][]).map(([k, v]) => (
                <div key={k} className="flex justify-between"><span className="text-muted font-semibold">{k}</span><span className="font-extrabold">{clp(v)}</span></div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2 mb-3">
            {(['retiro', 'ingreso'] as const).map(t => <button key={t} className="btn-soft !min-h-[44px] text-[13px]" onClick={() => setMv(t)}>{t === 'retiro' ? 'Retiro o gasto' : 'Ingreso'}</button>)}
          </div>
          <MovementList shiftId={open.id} />
          <button className="btn-coral w-full mt-3" onClick={() => setClosing(true)}>Cerrar caja</button>
        </>
      )}

      {history.length > 0 && (
        <div className="mt-6">
          <p className="text-[12px] font-extrabold uppercase tracking-wider text-muted mb-2">Cierres anteriores</p>
          <div className="space-y-2">
            {history.map(h => {
              const diff = (h.counted_cash ?? 0) - (h.expected_cash ?? 0)
              return (
                <div key={h.id} className="bodega-card p-3 flex items-center justify-between gap-2">
                  <div><p className="font-bold text-[14px]">{relTime(h.closed_at!)}</p><p className="text-[12px] text-muted">{h.staff_name} · contó {clp(h.counted_cash ?? 0)}</p></div>
                  <span className={`text-[13px] font-extrabold px-2.5 py-1 rounded-full ${diff === 0 ? 'bg-electricSoft text-electricDark' : 'bg-critSoft text-crit'}`}>{diff === 0 ? 'Cuadra' : (diff > 0 ? 'Sobra ' : 'Falta ') + clp(Math.abs(diff))}</span>
                </div>
              )
            })}
          </div>
        </div>
      )}
      {mv && <MovSheet type={mv} onClose={() => setMv(null)} />}
      {closing && sum && <CloseSheet expected={sum.expectedCash} onClose={() => setClosing(false)} />}
    </div>
  )
}

function MovementList({ shiftId }: { shiftId: string }) {
  const all = useApp(s => s.cashMovs)
  const list = all.filter(m => m.shift_id === shiftId).sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
  if (!list.length) return null
  return (
    <div className="space-y-1.5">
      {list.map(m => <div key={m.id} className="bg-white border border-line rounded-2xl px-3.5 py-2.5 flex justify-between text-[13px]"><span><b>{m.type === 'ingreso' ? 'Ingreso' : 'Retiro / gasto'}</b> <span className="text-muted">{m.note}</span></span><b className={m.type === 'ingreso' ? 'text-electricDark' : 'text-crit'}>{m.type === 'ingreso' ? '+' : '−'}{clp(m.amount)}</b></div>)}
    </div>
  )
}

function MovSheet({ type, onClose }: { type: 'retiro' | 'gasto' | 'ingreso'; onClose: () => void }) {
  const [amt, setAmt] = useState(''); const [note, setNote] = useState('')
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">{type === 'retiro' ? 'Retiro o gasto de caja' : 'Ingreso a caja'}</h3>
      <div className="space-y-3 mb-4">
        <Field label="Monto"><input className="inp !text-[18px] !font-extrabold" inputMode="numeric" autoFocus value={amt} onChange={e => setAmt(e.target.value.replace(/\D/g, ''))} /></Field>
        <Field label={type === 'retiro' ? 'Motivo (retiro o gasto)' : 'Motivo'}><input className="inp" value={note} onChange={e => setNote(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => { const n = parseInt(amt || '0', 10); if (!n) return toast('Ingresa un monto', 'coral'); withPin(() => { useApp.getState().addCashMovement(type, n, note.trim()); onClose() }, { always: true }) }}>Guardar</button></div>
    </Sheet>
  )
}

function CloseSheet({ expected, onClose }: { expected: number; onClose: () => void }) {
  const [counted, setCounted] = useState(String(expected)); const [note, setNote] = useState('')
  const n = parseInt(counted || '0', 10), diff = n - expected
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Cerrar caja</h3>
      <p className="text-[13px] text-muted mb-3">Esperado: <b>{clp(expected)}</b></p>
      <div className="space-y-3 mb-3">
        <Field label="Efectivo contado"><input className="inp !text-[20px] !font-extrabold" inputMode="numeric" value={counted} onChange={e => setCounted(e.target.value.replace(/\D/g, ''))} /></Field>
        <div className={`rounded-xl px-3.5 py-2.5 flex justify-between ${diff === 0 ? 'bg-electricSoft text-electricDark' : 'bg-critSoft text-crit'}`}><b>{diff === 0 ? 'Cuadra' : diff > 0 ? 'Sobra' : 'Falta'}</b><b>{clp(Math.abs(diff))}</b></div>
        <Field label="Nota (opcional)"><input className="inp" value={note} onChange={e => setNote(e.target.value)} /></Field>
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={() => { withPin(() => { useApp.getState().closeShift(n, note.trim()); toast('Caja cerrada'); onClose() }, { always: true, title: 'PIN para cerrar la caja' }) }}>Cerrar caja</button></div>
    </Sheet>
  )
}
