import { useEffect, useState } from 'react'
import { useApp } from '../state/store'
import { Icon, PinPad, Sheet, toast } from './kit'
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
  const [boss, setBoss] = useState(false); const [pick, setPick] = useState<string | null>(null)
  const [pin, setPin] = useState(''); const [pw, setPw] = useState(''); const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false)
  useEffect(() => { open = r => { setPin(''); setPw(''); setErr(null); setPick(null); setBoss(r.onlyBoss); setReq(r) }; return () => { open = null } }, [])
  if (!req) return null
  const bosses = staff.filter(s => s.active && isBossRole(s.role) && (s.store_id === null || s.store_id === storeId))
  const bossId = pick ?? (bosses.length === 1 ? bosses[0].id : null)
  const close = (ok: boolean) => { const r = req; setReq(null); r.done(ok) }
  const done = () => {
    const st = useApp.getState(); const me = st.staff.find(x => x.id === st.staffId)
    if (!me) return false
    toast(`${me.name} · ${ROLE_LABEL[me.role]}`); close(true); return true
  }
  const enterPin = async (v: string) => {
    if (busy) return
    setBusy(true); const msg = await useApp.getState().loginPin(v); setBusy(false)
    if (msg || !done()) { setErr(msg ?? 'PIN incorrecto.'); setPin(''); navigator.vibrate?.(120) }
  }
  const enterPw = async () => {
    if (busy || !bossId || !pw) return
    setBusy(true); const msg = await useApp.getState().loginPassword(bossId, pw); setBusy(false)
    if (msg || !done()) { setErr(msg ?? 'Contraseña incorrecta.'); setPw('') }
  }
  const onPin = (v: string) => { setErr(null); setPin(v); if (v.length === 4) void enterPin(v) }
  return (
    <Sheet open onClose={() => close(false)}>
      <p className="flex items-center gap-2 text-electric text-[12px] font-extrabold uppercase tracking-wider mb-1"><Icon name="shield" className="w-4 h-4" />{req.title}</p>
      {!boss ? (
        <>
          <h3 className="text-[20px] font-extrabold">Ingresa tu PIN</h3>
          <p className={`text-[13px] font-semibold mb-3 ${err ? 'text-crit' : 'text-muted'}`}>{err ?? `${store?.name ?? ''} · tu PIN te identifica, queda a tu nombre`}</p>
          <div className="flex justify-center gap-3 mb-4">{[0, 1, 2, 3].map(i => <span key={i} className={`w-4 h-4 rounded-full ${i < pin.length ? 'bg-electric' : 'bg-[#CBD5E1]'}`} />)}</div>
          <PinPad value={pin} onChange={onPin} />
          <button className="w-full mt-3 text-[13px] font-bold text-electricDark" onClick={() => { setBoss(true); setErr(null) }}>Soy jefe: entrar con contraseña</button>
        </>
      ) : (
        <>
          <h3 className="text-[20px] font-extrabold">Contraseña del jefe</h3>
          <p className={`text-[13px] font-semibold mb-3 ${err ? 'text-crit' : 'text-muted'}`}>{err ?? 'Solo el jefe tiene contraseña. Los vendedores usan PIN.'}</p>
          {bosses.length > 1 && (
            <div className="flex gap-2 flex-wrap mb-3">{bosses.map(b => <button key={b.id} onClick={() => setPick(b.id)} className={`pressable px-3.5 py-2 rounded-full text-[13px] font-bold ${bossId === b.id ? 'bg-electric text-white' : 'bg-canvas text-muted'}`}>{b.name}</button>)}</div>
          )}
          {bosses.length === 1 && <p className="text-[13px] font-bold mb-2">{bosses[0].name}</p>}
          <form onSubmit={e => { e.preventDefault(); void enterPw() }}>
            <input className="inp mb-3" type="password" autoComplete="current-password" autoFocus placeholder="Contraseña" value={pw} onChange={e => { setErr(null); setPw(e.target.value) }} />
            <button className="btn-primary w-full" disabled={busy || !bossId || !pw}>{busy ? 'Verificando…' : 'Entrar'}</button>
          </form>
          {!req.onlyBoss && <button className="w-full mt-3 text-[13px] font-bold text-electricDark" onClick={() => { setBoss(false); setErr(null) }}>Soy vendedor: usar PIN</button>}
        </>
      )}
      <button className="btn-ghost w-full mt-3" onClick={() => close(false)}>Cancelar</button>
    </Sheet>
  )
}
