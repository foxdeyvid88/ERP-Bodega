import { useState } from 'react'
import { useApp } from '../state/store'
import { Icon, PinPad, toast } from '../ui/kit'

const Logo = () => (
  <div className="flex items-center gap-3 mb-6">
    <div className="w-12 h-12 rounded-2xl bg-bodega-green text-white flex items-center justify-center font-extrabold text-2xl shadow-float">B</div>
    <div><p className="text-[24px] font-extrabold leading-none">Bodega</p><p className="text-[12px] text-bodega-muted font-semibold">Punto de venta para tu almacén</p></div>
  </div>
)
const Wrap = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-full flex items-center justify-center p-5 bg-gradient-to-br from-[#F6F3ED] to-[#EAE6DE]">
    <div className="w-full max-w-sm">{children}</div>
  </div>
)

export function AuthScreen({ cloud }: { cloud: boolean }) {
  const [mode, setMode] = useState<'in' | 'up'>('in')
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true)
    const err = mode === 'in' ? await useApp.getState().signIn(email.trim(), pw) : await useApp.getState().signUp(email.trim(), pw)
    setBusy(false)
    if (err) toast(err, 'coral')
  }
  return (
    <Wrap>
      <Logo />
      <div className="bodega-card p-5 space-y-3">
        {cloud ? (
          <form onSubmit={submit} className="space-y-3">
            <h1 className="text-[20px] font-extrabold">{mode === 'in' ? 'Entrar a tu cuenta' : 'Crear cuenta de dueño'}</h1>
            <div><label className="lbl">Correo</label><input className="inp" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></div>
            <div><label className="lbl">Contraseña</label><input className="inp" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} required value={pw} onChange={e => setPw(e.target.value)} /></div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}</button>
            <button type="button" className="w-full text-[13px] font-bold text-bodega-greenDark" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
              {mode === 'in' ? '¿Primera vez? Crear cuenta' : 'Ya tengo cuenta'}
            </button>
          </form>
        ) : (
          <p className="text-[13px] text-bodega-muted font-medium">La base de datos en la nube aún no está conectada. Puedes probar todo en modo demo; los datos quedan solo en este dispositivo.</p>
        )}
        <button className={cloud ? 'btn-soft w-full' : 'btn-primary w-full'} onClick={() => void useApp.getState().startDemo()}>Probar en modo demo</button>
        <p className="text-[11px] text-bodega-muted text-center">Demo: Doña Rosa (dueña) PIN 1234 · Matías PIN 1111 · Camila PIN 2222</p>
      </div>
    </Wrap>
  )
}

export function Onboarding() {
  const [f, setF] = useState({ company: '', store: '', comuna: '', ownerName: '', pin: '' }); const [busy, setBusy] = useState(false)
  const upd = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\d{4}$/.test(f.pin)) return toast('El PIN debe tener 4 números', 'coral')
    setBusy(true); const err = await useApp.getState().createCompany(f); setBusy(false)
    if (err) toast(err, 'coral')
  }
  return (
    <Wrap>
      <Logo />
      <form onSubmit={submit} className="bodega-card p-5 space-y-3">
        <h1 className="text-[20px] font-extrabold">Configura tu negocio</h1>
        <div><label className="lbl">Nombre del negocio</label><input className="inp" required value={f.company} onChange={upd('company')} placeholder="Ej: Almacén Doña Rosa" /></div>
        <div className="grid grid-cols-2 gap-2.5">
          <div><label className="lbl">Primera bodega</label><input className="inp" required value={f.store} onChange={upd('store')} placeholder="Centro" /></div>
          <div><label className="lbl">Comuna</label><input className="inp" value={f.comuna} onChange={upd('comuna')} /></div>
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div><label className="lbl">Tu nombre</label><input className="inp" required value={f.ownerName} onChange={upd('ownerName')} /></div>
          <div><label className="lbl">Tu PIN (4 números)</label><input className="inp" inputMode="numeric" maxLength={4} required value={f.pin} onChange={upd('pin')} /></div>
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Creando…' : 'Crear mi bodega'}</button>
        <button type="button" className="w-full text-[13px] font-bold text-bodega-muted" onClick={() => void useApp.getState().signOut()}>Salir</button>
      </form>
    </Wrap>
  )
}

/** Este dispositivo aún no sabe a qué bodega pertenece. */
export function StoreSetup() {
  const stores = useApp(s => s.stores).filter(s => s.active)
  const loading = stores.length === 0
  return (
    <Wrap>
      <Logo />
      <div className="bodega-card p-5 space-y-2">
        <h1 className="text-[20px] font-extrabold">¿En qué bodega está este equipo?</h1>
        {loading && <p className="text-[13px] text-bodega-muted">Descargando datos…</p>}
        {stores.map(s => (
          <button key={s.id} className="pressable w-full min-h-[54px] px-4 rounded-2xl border-2 border-bodega-border text-left" onClick={() => useApp.getState().setDeviceStore(s.id)}>
            <span className="block font-bold text-[14px]">{s.name}</span><span className="block text-[12px] text-bodega-muted">{s.comuna}</span>
          </button>
        ))}
      </div>
    </Wrap>
  )
}

export function PinScreen() {
  const staff = useApp(s => s.staff)
  const store = useApp(s => s.stores.find(x => x.id === s.deviceStoreId))
  const [pick, setPick] = useState<string | null>(null); const [pin, setPin] = useState(''); const [err, setErr] = useState(false); const [busy, setBusy] = useState(false)
  const list = staff.filter(s => s.active && (s.store_id === null || s.store_id === store?.id))
  const sel = list.find(s => s.id === pick)

  const enter = async (value: string) => {
    if (!sel || busy) return
    setBusy(true)
    const ok = await useApp.getState().loginStaff(sel.id, value)
    setBusy(false)
    if (!ok) { setErr(true); setPin(''); navigator.vibrate?.(120) }
  }
  const onPin = (v: string) => { setErr(false); setPin(v); if (v.length === 4) void enter(v) }

  return (
    <Wrap>
      <Logo />
      <div className="bodega-card p-5">
        <p className="text-[12px] font-bold text-bodega-muted">{store?.name}</p>
        {!sel ? (
          <>
            <h1 className="text-[20px] font-extrabold mb-3">¿Quién está en turno?</h1>
            <div className="space-y-2">
              {list.map(s => (
                <button key={s.id} className="pressable w-full min-h-[56px] px-4 rounded-2xl border-2 border-bodega-border flex items-center gap-3 text-left" onClick={() => { setPick(s.id); setPin(''); setErr(false) }}>
                  <span className="w-9 h-9 rounded-full bg-bodega-greenSoft text-bodega-greenDark font-extrabold flex items-center justify-center">{s.name[0]}</span>
                  <span><span className="block font-bold text-[15px]">{s.name}</span><span className="block text-[12px] text-bodega-muted">{s.role === 'owner' ? 'Dueño' : s.role === 'admin' ? 'Administrador' : 'Cajero'}</span></span>
                </button>
              ))}
              {list.length === 0 && <p className="text-[13px] text-bodega-muted">No hay usuarios activos para esta bodega.</p>}
            </div>
            <button className="mt-4 text-[13px] font-bold text-bodega-muted" onClick={() => void useApp.getState().signOut()}>Cerrar sesión del dispositivo</button>
          </>
        ) : (
          <>
            <button className="text-[13px] font-bold text-bodega-muted flex items-center gap-1 mb-2" onClick={() => setPick(null)}><Icon name="back" className="w-4 h-4" />Cambiar usuario</button>
            <h1 className="text-[20px] font-extrabold">Hola, {sel.name}</h1>
            <p className={`text-[13px] font-semibold mb-3 ${err ? 'text-bodega-coral' : 'text-bodega-muted'}`}>{err ? 'PIN incorrecto, intenta de nuevo' : 'Ingresa tu PIN de 4 números'}</p>
            <div className="flex justify-center gap-3 mb-4">{[0, 1, 2, 3].map(i => <span key={i} className={`w-4 h-4 rounded-full ${i < pin.length ? 'bg-bodega-green' : 'bg-[#E0DCD5]'}`} />)}</div>
            <PinPad value={pin} onChange={onPin} />
          </>
        )}
      </div>
    </Wrap>
  )
}
