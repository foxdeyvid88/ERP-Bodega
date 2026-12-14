import { useEffect, useState } from 'react'
import { useApp } from '../state/store'
import { Icon, PinPad, Sheet } from './kit'
import { ROLE_LABEL } from '../lib/types'
import { isBossRole } from '../nav'

interface Req { title: string; onlyBoss: boolean; keep: boolean; done: (ok: boolean) => void }
let open: ((r: Req) => void) | null = null

/**
 * Identifica quién hace una acción. El equipo se comparte: nadie inicia sesión para vender, cada acción pide el PIN de quien la hace.
 * Si ya hay un jefe identificado (modo jefe) y la acción no es de las que siempre piden PIN, se ejecuta directo a su nombre.
 * `fn` corre con la identidad (y el token de turno) de la persona; al terminar se restaura la sesión anterior.
 */
export function withPin(fn: () => void | Promise<void>, opts: { always?: boolean; title?: string } = {}) {
  const run = async (restore?: { staffId: string | null; token: string | null; tokenExp: string | null }) => {
    try { await fn() } finally { if (restore) useApp.setState(restore) }
  }
  const st = useApp.getState()
  if (st.staffId && !opts.always) { void run(); return }
  if (!open) return
  const prev = { staffId: st.staffId, token: st.token, tokenExp: st.tokenExp }
  open({ title: opts.title ?? 'Confirma con tu PIN', onlyBoss: false, keep: false, done: ok => { if (ok) void run(prev); else useApp.setState(prev) } })
}

/** Entra al modo jefe (queda identificado hasta bloquear o por inactividad). */
export function unlockBoss() {
  open?.({ title: 'Modo jefe', onlyBoss: true, keep: true, done: () => {} })
}

export function PinGateHost() {
  const [req, setReq] = useState<Req | null>(null)
  const staff = useApp(s => s.staff), storeId = useApp(s => s.deviceStoreId), store = useApp(s => s.stores.find(x => x.id === s.deviceStoreId))
  const [pick, setPick] = useState<string | null>(null); const [pin, setPin] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => { open = r => { setPick(null); setPin(''); setErr(null); setReq(r) }; return () => { open = null } }, [])
  if (!req) return null
  const list = staff.filter(s => s.active && (s.store_id === null || s.store_id === storeId) && (!req.onlyBoss || isBossRole(s.role)))
  const sel = list.find(s => s.id === pick)
  const close = (ok: boolean) => { const r = req; setReq(null); r.done(ok) }
  const enter = async (v: string) => {
    if (!sel || busy) return
    setBusy(true)
    const msg = await useApp.getState().loginStaff(sel.id, v)
    setBusy(false)
    if (msg) { setErr(msg); setPin(''); navigator.vibrate?.(120); return }
    close(true)
  }
  const onPin = (v: string) => { setErr(null); setPin(v); if (v.length === 4) void enter(v) }
  return (
    <Sheet open onClose={() => close(false)}>
      <p className="flex items-center gap-2 text-electric text-[12px] font-extrabold uppercase tracking-wider mb-1"><Icon name="shield" className="w-4 h-4" />{req.title}</p>
      {!sel ? (
        <>
          <h3 className="text-[20px] font-extrabold">¿Quién eres?</h3>
          <p className="text-[13px] text-muted mb-3">{store?.name}. Elige tu nombre para que quede a tu nombre.</p>
          <div className="space-y-2 max-h-[48dvh] overflow-y-auto no-scrollbar">
            {list.map(s => (
              <button key={s.id} className="pressable w-full min-h-[56px] px-4 rounded-2xl border-2 border-line flex items-center gap-3 text-left" onClick={() => { setPick(s.id); setPin(''); setErr(null) }}>
                <span className="w-9 h-9 rounded-full bg-electricSoft text-electricDark font-extrabold flex items-center justify-center">{s.name[0]}</span>
                <span><span className="block font-bold text-[15px]">{s.name}</span><span className="block text-[12px] text-muted">{ROLE_LABEL[s.role]}</span></span>
              </button>
            ))}
            {!list.length && <p className="text-[13px] text-muted">No hay usuarios para esta bodega.</p>}
          </div>
          <button className="btn-ghost w-full mt-3" onClick={() => close(false)}>Cancelar</button>
        </>
      ) : (
        <>
          <button className="text-[13px] font-bold text-muted flex items-center gap-1 mb-2" onClick={() => setPick(null)}><Icon name="back" className="w-4 h-4" />Cambiar</button>
          <h3 className="text-[20px] font-extrabold">Hola, {sel.name}</h3>
          <p className={`text-[13px] font-semibold mb-3 ${err ? 'text-crit' : 'text-muted'}`}>{err ?? 'Ingresa tu PIN de 4 números'}</p>
          <div className="flex justify-center gap-3 mb-4">{[0, 1, 2, 3].map(i => <span key={i} className={`w-4 h-4 rounded-full ${i < pin.length ? 'bg-electric' : 'bg-[#CBD5E1]'}`} />)}</div>
          <PinPad value={pin} onChange={onPin} />
        </>
      )}
    </Sheet>
  )
}
