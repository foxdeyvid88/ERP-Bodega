import { useState } from 'react'
import { useApp } from '../state/store'
import { SyntechLogo, toast } from '../ui/kit'
import { ContactoSheet } from '../ui/Contacto'
import { supabase } from '../lib/supabase'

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
  const [email, setEmail] = useState(''); const [pw, setPw] = useState(''); const [busy, setBusy] = useState(false); const [show, setShow] = useState(false)
  const [contacto, setContacto] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    // Sin base de datos conectada, el formulario entra al modo de prueba (los datos quedan solo en este equipo).
    if (!cloud) return void useApp.getState().startDemo()
    setBusy(true)
    const err = await useApp.getState().signIn(email.trim(), pw)
    setBusy(false)
    if (err) toast(err, 'coral')
  }
  const forgot = async () => {
    if (!supabase) return
    if (!email.trim()) return toast('Escribe tu correo arriba y vuelve a tocar «¿Olvidaste tu contraseña?»', 'warn')
    const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: window.location.origin })
    if (error) toast('No pudimos enviar el correo. Intenta de nuevo en un minuto.', 'coral')
    else toast('Si ese correo tiene una cuenta, te enviamos un enlace para crear una contraseña nueva.')
  }
  return (
    <Wrap>
      <form onSubmit={submit} className="bodega-card p-5 space-y-3.5 shadow-float">
        <div>
          <h1 className="text-[22px] font-extrabold">Inicia sesión</h1>
          <p className="text-[13px] text-muted font-medium">Entra con el correo y la contraseña de tu negocio. Después eliges tu bodega y cómo vas a usar la app.</p>
        </div>
        <div><label className="lbl">Correo</label><input className="inp" type="email" autoComplete="email" required={cloud} placeholder="correo@minegocio.cl" value={email} onChange={e => setEmail(e.target.value)} /></div>
        <div>
          <label className="lbl">Contraseña</label>
          <div className="relative">
            <input className="inp !pr-20" type={show ? 'text' : 'password'} autoComplete="current-password" minLength={cloud ? 6 : undefined} required={cloud} value={pw} onChange={e => setPw(e.target.value)} />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-bold text-electricDark">{show ? 'Ocultar' : 'Mostrar'}</button>
          </div>
        </div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Un momento…' : 'Entrar'}</button>
        {cloud && <button type="button" className="w-full text-[13px] font-bold text-muted" onClick={forgot}>¿Olvidaste tu contraseña?</button>}
        <button type="button" className="w-full text-[13px] font-bold text-electricDark" onClick={() => setContacto(true)}>¿Tu negocio aún no tiene cuenta? Solicítala aquí</button>
        {cloud && (
          <div className="border-t border-line pt-3.5 space-y-1.5">
            <button type="button" className="btn-soft w-full" onClick={() => { useApp.getState().startDemo() }}>Ver demostración</button>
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

const Section = ({ n, title, children }: { n: string; title: string; children: React.ReactNode }) => (
  <section className="space-y-3">
    <h2 className="flex items-center gap-2 text-[14px] font-extrabold"><span className="w-6 h-6 rounded-full bg-electric text-white text-[12px] flex items-center justify-center">{n}</span>{title}</h2>
    {children}
  </section>
)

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
      <form onSubmit={submit} className="bodega-card p-5 space-y-3.5" autoComplete="off">
        <div>
          <h1 className="text-[20px] font-extrabold">Configura tu negocio</h1>
          <p className="text-[13px] text-muted font-medium">Es la primera vez que entras. Completa estos datos una sola vez; después puedes cambiar casi todo desde la app.</p>
        </div>
        <Section n="1" title="Tu negocio">
          <div><label className="lbl">Nombre del negocio</label><input className="inp" required value={f.company} onChange={upd('company')} placeholder="Ej: Almacén Doña Rosa" /><p className="hint">Es el nombre que verán tus clientes en los comprobantes.</p></div>
          <div className="grid grid-cols-2 gap-2.5">
            <div><label className="lbl">Nombre de tu primera bodega</label><input className="inp" required value={f.store} onChange={upd('store')} placeholder="Ej: Centro" /></div>
            <div><label className="lbl">Comuna</label><input className="inp" value={f.comuna} onChange={upd('comuna')} placeholder="Ej: Santiago" /></div>
          </div>
          <p className="hint -mt-1">Una bodega es un local o punto de venta. Si tienes más, las agregas después.</p>
        </Section>
        <Section n="2" title="Tú, el jefe">
          <div><label className="lbl">Tu nombre</label><input className="inp" required autoComplete="off" value={f.ownerName} onChange={upd('ownerName')} placeholder="Ej: Rosa Pérez" /><p className="hint">Aparecerá en las ventas que hagas.</p></div>
          <div><label className="lbl">Tu PIN de venta (4 números)</label><input className="inp" inputMode="numeric" maxLength={4} required autoComplete="off" value={f.pin} onChange={e => setF({ ...f, pin: e.target.value.replace(/\D/g, '') })} placeholder="Ej: 4821" /><p className="hint">Lo usarás cada vez que cobres o fíes, para que quede registrado que fuiste tú. Cada persona del local tiene el suyo.</p></div>
          <div><label className="lbl">Contraseña de jefe (modo administrador)</label><input className="inp" type="password" name="clave-jefe" autoComplete="new-password" minLength={6} required value={f.password} onChange={upd('password')} placeholder="Mínimo 6 caracteres" /><p className="hint">Abre las partes del jefe: costos, reportes, equipo y configuración. <b>Debe ser distinta a la contraseña con la que entraste</b> y no se la des a los vendedores.</p></div>
        </Section>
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

/** Después de entrar y elegir la bodega: ¿venderás o administrarás? Administrar pide la contraseña de jefe. */
export function ModoSetup({ onVender, onAdministrar }: { onVender: () => void; onAdministrar: () => void }) {
  const store = useApp(s => s.stores.find(x => x.id === s.deviceStoreId))
  return (
    <Wrap>
      <div className="bodega-card p-5 space-y-3">
        <div><h1 className="text-[20px] font-extrabold">¿Qué vas a hacer ahora?</h1><p className="text-[13px] text-muted font-medium">Estás en <b>{store?.name}</b>. Puedes cambiar de modo cuando quieras desde el menú ⋮.</p></div>
        <button className="pressable w-full rounded-2xl border-2 border-line p-4 text-left" onClick={onVender}>
          <span className="block text-[16px] font-extrabold">Vender</span>
          <span className="block text-[12px] text-muted font-medium mt-0.5">Cobrar, fiar y atender clientes. Cada venta se confirma con tu PIN personal.</span>
        </button>
        <button className="pressable w-full rounded-2xl border-2 border-electric bg-electricSoft p-4 text-left" onClick={onAdministrar}>
          <span className="block text-[16px] font-extrabold text-electricDark">Administrar</span>
          <span className="block text-[12px] text-muted font-medium mt-0.5">Precios, costos, reportes, equipo y bodegas. Pide la contraseña de administrador.</span>
        </button>
        <button type="button" className="w-full pt-1 text-[13px] font-bold text-muted" onClick={() => void useApp.getState().signOut()}>Salir de la cuenta</button>
      </div>
    </Wrap>
  )
}

/** Pantalla que ve quien llega desde el correo de invitación (o de «olvidé mi contraseña»): elige su propia contraseña. */
export function SetPassword({ email, onDone }: { email: string | null; onDone: () => void }) {
  const [pw, setPw] = useState(''); const [pw2, setPw2] = useState(''); const [show, setShow] = useState(false); const [busy, setBusy] = useState(false)
  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (pw.length < 8) return toast('La contraseña debe tener al menos 8 caracteres', 'coral')
    if (pw !== pw2) return toast('Las dos contraseñas no coinciden', 'coral')
    if (!supabase) return
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (error) return toast(error.message.includes('different') ? 'Elige una contraseña distinta a la anterior.' : 'No se pudo guardar la contraseña. Pide un enlace nuevo e inténtalo otra vez.', 'coral')
    history.replaceState(null, '', window.location.pathname)
    toast('Contraseña guardada')
    onDone()
  }
  return (
    <Wrap>
      <form onSubmit={submit} className="bodega-card p-5 space-y-3.5 shadow-float" autoComplete="off">
        <div>
          <h1 className="text-[22px] font-extrabold">Crea tu contraseña</h1>
          <p className="text-[13px] text-muted font-medium">{email ? <>Tu cuenta es <b>{email}</b>. </> : null}Elige la contraseña con la que vas a entrar a Bodega. Solo tú la sabrás.</p>
        </div>
        <div>
          <label className="lbl">Contraseña nueva</label>
          <div className="relative">
            <input className="inp !pr-20" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={pw} onChange={e => setPw(e.target.value)} />
            <button type="button" onClick={() => setShow(!show)} className="absolute right-3 top-1/2 -translate-y-1/2 text-[12px] font-bold text-electricDark">{show ? 'Ocultar' : 'Mostrar'}</button>
          </div>
          <p className="hint">Mínimo 8 caracteres.</p>
        </div>
        <div><label className="lbl">Repite la contraseña</label><input className="inp" type={show ? 'text' : 'password'} autoComplete="new-password" minLength={8} required value={pw2} onChange={e => setPw2(e.target.value)} /></div>
        <button className="btn-primary w-full" disabled={busy}>{busy ? 'Guardando…' : 'Guardar y continuar'}</button>
      </form>
    </Wrap>
  )
}
