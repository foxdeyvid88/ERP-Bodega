import { useState } from 'react'
import { useApp } from '../state/store'
import { SyntechLogo, toast } from '../ui/kit'
import { ContactoSheet } from '../ui/Contacto'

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
  const [rol, setRol] = useState<'admin' | 'vendedor'>('admin')
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false); const [show, setShow] = useState(false)
  const [contacto, setContacto] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    sessionStorage.setItem('bodega.entrar', rol)
    // Sin base de datos conectada, el formulario entra al modo de prueba (los datos quedan solo en este equipo).
    if (!cloud) return void useApp.getState().startDemo()
    setBusy(true)
    const err = await useApp.getState().signIn(email.trim(), pw)
    setBusy(false)
    if (err) toast(err, 'coral')
  }
  const Tab = ({ id, titulo, sub }: { id: 'admin' | 'vendedor'; titulo: string; sub: string }) => (
    <button type="button" onClick={() => setRol(id)} className={`pressable flex-1 rounded-2xl border-2 px-3 py-3 text-left ${rol === id ? 'border-electric bg-electricSoft' : 'border-line bg-white'}`}>
      <span className={`block text-[15px] font-extrabold ${rol === id ? 'text-electricDark' : ''}`}>{titulo}</span><span className="block text-[11px] text-muted font-medium leading-tight mt-0.5">{sub}</span>
    </button>
  )
  return (
    <Wrap>
      <form onSubmit={submit} className="bodega-card p-5 space-y-3.5 shadow-float">
        <div>
          <h1 className="text-[22px] font-extrabold">¿Cómo quieres ingresar?</h1>
        </div>
        <div className="flex gap-2.5">
          <Tab id="admin" titulo="Administrador" sub="Manejo todas mis bodegas" />
          <Tab id="vendedor" titulo="Vendedor" sub="Atiendo en mi bodega" />
        </div>
        <p className="text-[13px] text-muted font-medium">{rol === 'admin'
          ? 'Entra con el correo y la contraseña de tu negocio. Podrás elegir la bodega y entrar al modo administrador.'
          : 'Entra con el correo del negocio que te dio tu jefe, elige tu bodega y vende con tu PIN personal.'}</p>
        <div><label className="lbl">Correo</label><input className="inp" type="email" autoComplete="email" required={cloud} placeholder="correo@minegocio.cl" value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div>
          <label className="lbl">Contraseña</label>
          <div className="relative">
            <input className="inp !pr-20" type={show ? 'text' : 'password'} autoComplete="current-password" minLength={cloud ? 6 : undefined} required={cloud} value={pw} onChange={e => setPw(e.target.value)} />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-bold text-electricDark">{show ? 'Ocultar' : 'Mostrar'}</button>
          </div>
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Un momento…' : rol === 'admin' ? 'Entrar como administrador' : 'Entrar como vendedor'}</button>
        <button type="button" className="w-full text-[13px] font-bold text-electricDark" onClick={() => setContacto(true)}>¿Tu negocio aún no tiene cuenta? Solicítala aquí</button>
        {cloud && (
          <div className="border-t border-line pt-3.5 space-y-1.5">
            <button type="button" className="btn-soft w-full" onClick={() => { sessionStorage.removeItem('bodega.entrar'); useApp.getState().startDemo() }}>Ver demostración</button>
            <p className="text-[11px] text-muted text-center">Negocio de ejemplo para mostrar la app: los datos quedan solo en este equipo, no en la base real. PIN de venta: 1234 (jefa), 1111, 2222. Contraseña de jefe: jefe1234.</p>
          </div>
        )}
        {!cloud && <p className="text-[12px] text-muted text-center font-medium">Modo de prueba: la base de datos aún no está conectada, así que entra con cualquier correo y contraseña (o déjalos vacíos). Los datos quedan solo en este equipo.</p>}
        {!cloud && <p className="text-[11px] text-muted text-center">PIN de venta del demo: Doña Rosa (jefa) 1234 · Matías 1111 · Camila 2222. Contraseña de jefe: jefe1234</p>}
      </form>
      {contacto && <ContactoSheet tipo="cuenta_nueva" onClose={() => setContacto(false)} />}
    </Wrap>
  )
}

export function Onboarding() {
  const [f, setF] = useState({ company: '', store: '', comuna: '', ownerName: '', pin: '', password: '' }); const [busy, setBusy] = useState(false)
  const upd = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value })
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!/^\d{4}$/.test(f.pin)) return toast('Tu PIN de venta debe tener 4 números', 'coral')
    if (f.password.length < 6) return toast('La contraseña debe tener al menos 6 caracteres', 'coral')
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
          <div><label className="lbl">Tu PIN de venta (4 números)</label><input className="inp" inputMode="numeric" maxLength={4} required value={f.pin} onChange={upd('pin')} /></div>
        </div>
        <div><label className="lbl">Contraseña de jefe (para el modo administrador)</label><input className="inp" type="password" minLength={6} required value={f.password} onChange={upd('password')} placeholder="Mín. 6 caracteres" /></div>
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
        <div><h1 className="text-[20px] font-extrabold">¿A qué bodega quieres ingresar?</h1><p className="text-[13px] text-muted font-medium">Elige dónde vas a trabajar con este equipo.</p></div>
        {loading && <p className="text-[13px] text-muted">Descargando datos…</p>}
        {stores.map(s => (
          <button key={s.id} className="pressable w-full min-h-[54px] px-4 rounded-2xl border-2 border-line text-left" onClick={() => useApp.getState().setDeviceStore(s.id)}>
            <span className="block font-bold text-[14px]">{s.name}</span><span className="block text-[12px] text-muted">{s.comuna}</span>
          </button>
        ))}
        <button type="button" className="w-full pt-2 text-[13px] font-bold text-muted" onClick={() => void useApp.getState().signOut()}>Salir de la cuenta</button>
      </div>
    </Wrap>
  )
}
