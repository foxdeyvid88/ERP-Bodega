import { useState } from 'react'
import { useApp } from '../state/store'
import { SyntechLogo, toast } from '../ui/kit'

const Wrap = ({ children }: { children: React.ReactNode }) => (
  <div className="min-h-full bg-canvas flex flex-col overflow-y-auto">
    <div className="bg-black text-white text-center px-6 pt-[max(env(safe-area-inset-top),56px)] pb-16 rounded-b-[36px]">
      <SyntechLogo className="text-[40px]" />
      <p className="text-[12px] text-white/60 font-semibold mt-3 tracking-[0.18em] uppercase">Bodega · punto de venta</p>
    </div>
    <div className="w-full max-w-sm mx-auto px-5 -mt-9 pb-10">{children}</div>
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
      <div className="bodega-card p-5 space-y-3 shadow-float">
        {cloud ? (
          <form onSubmit={submit} className="space-y-3">
            <h1 className="text-[20px] font-extrabold">{mode === 'in' ? 'Entrar a tu cuenta' : 'Crear cuenta de la empresa'}</h1>
            <div><label className="lbl">Correo</label><input className="inp" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></div>
            <div><label className="lbl">Contraseña</label><input className="inp" type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} required value={pw} onChange={e => setPw(e.target.value)} /></div>
            <button className="btn-primary w-full" disabled={busy}>{busy ? 'Un momento…' : mode === 'in' ? 'Entrar' : 'Crear cuenta'}</button>
            <button type="button" className="w-full text-[13px] font-bold text-electricDark" onClick={() => setMode(mode === 'in' ? 'up' : 'in')}>
              {mode === 'in' ? '¿Primera vez? Crear cuenta' : 'Ya tengo cuenta'}
            </button>
          </form>
        ) : (
          <p className="text-[13px] text-muted font-medium">La base de datos en la nube aún no está conectada. Puedes probar todo en modo demo; los datos quedan solo en este dispositivo.</p>
        )}
        <button className={cloud ? 'btn-soft w-full' : 'btn-primary w-full'} onClick={() => void useApp.getState().startDemo()}>Probar en modo demo</button>
        <p className="text-[11px] text-muted text-center">En el demo, al cobrar se pide un PIN: Doña Rosa (jefa) 1234 · Matías (vendedor) 1111 · Camila (vendedora) 2222</p>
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
        <button type="button" className="w-full text-[13px] font-bold text-muted" onClick={() => void useApp.getState().signOut()}>Salir</button>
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
      <div className="bodega-card p-5 space-y-2">
        <h1 className="text-[20px] font-extrabold">¿En qué bodega está este equipo?</h1>
        {loading && <p className="text-[13px] text-muted">Descargando datos…</p>}
        {stores.map(s => (
          <button key={s.id} className="pressable w-full min-h-[54px] px-4 rounded-2xl border-2 border-line text-left" onClick={() => useApp.getState().setDeviceStore(s.id)}>
            <span className="block font-bold text-[14px]">{s.name}</span><span className="block text-[12px] text-muted">{s.comuna}</span>
          </button>
        ))}
      </div>
    </Wrap>
  )
}
