import { useState } from 'react'
import { useApp } from '../state/store'
import { Field, Icon, Sheet, toast } from '../ui/kit'
import { clp } from '../lib/format'
import { PLAN_PRICE_PER_STORE, ROLE_LABEL, type Staff } from '../lib/types'

export default function Plan({ section }: { section: 'bodegas' | 'equipo' }) {
  const company = useApp(s => s.company)
  const stores = useApp(s => s.stores).filter(s => s.active)
  const staff = useApp(s => s.staff).filter(s => s.active)
  const mode = useApp(s => s.mode)
  const email = useApp(s => s.userEmail)
  const [addStore, setAddStore] = useState(false)
  const [editStaff, setEditStaff] = useState<Partial<Staff> | null>(null)

  if (section === 'bodegas') return (
    <div className="px-5 pt-3 pb-10 max-w-2xl mx-auto">
      <h1 className="text-[26px] font-extrabold mb-3">Mis bodegas</h1>
      <div className="bodega-card p-4 mb-3 !bg-midnight !border-midnight text-white">
        <p className="text-[13px] font-semibold text-white/70">{company?.name} · Plan SYNTECH Bodega</p>
        <p className="text-[34px] font-extrabold font-display leading-tight">{clp(stores.length * PLAN_PRICE_PER_STORE)}<span className="text-[15px] font-bold text-white/70">/mes</span></p>
        <p className="text-[13px] text-white/70">{stores.length} {stores.length === 1 ? 'bodega activa' : 'bodegas activas'} × {clp(PLAN_PRICE_PER_STORE)}</p>
        <p className="text-[11px] text-white/50 mt-2">Versión de prueba: aún no se cobra ninguna suscripción.</p>
      </div>
      <h2 className="text-[14px] font-extrabold mb-2">Facturación por bodega</h2>
      <div className="space-y-2 mb-2">
        {stores.map(s => <div key={s.id} className="bodega-card p-3.5 flex justify-between items-center"><div><p className="font-bold text-[15px]">{s.name}</p><p className="text-[12px] text-muted">{s.comuna || 'Sin comuna'}</p></div><b className="text-[13px] text-electricDark">{clp(PLAN_PRICE_PER_STORE)}/mes</b></div>)}
        <div className="flex justify-between px-1 pt-1 text-[14px] font-extrabold"><span>Total mensual</span><span>{clp(stores.length * PLAN_PRICE_PER_STORE)}</span></div>
      </div>
      <button className="btn-primary w-full mb-6" onClick={() => setAddStore(true)}><Icon name="plus" className="w-4 h-4" />Agregar bodega ({clp(PLAN_PRICE_PER_STORE)}/mes)</button>
      <div className="bodega-card p-4 text-[13px] text-muted space-y-1.5">
        <p><b className="text-midnight">Boletas:</b> por ahora cada venta genera un comprobante interno sin validez tributaria. La boleta electrónica del SII se conectará con un proveedor antes de vender a negocios reales.</p>
        <p><b className="text-midnight">Cuenta:</b> {mode === 'demo' ? 'Modo demo (datos solo en este dispositivo)' : email}</p>
      </div>
      {addStore && <StoreSheet onClose={() => setAddStore(false)} />}
    </div>
  )

  return (
    <div className="px-5 pt-3 pb-10 max-w-2xl mx-auto">
      <h1 className="text-[26px] font-extrabold mb-1">Equipo y roles</h1>
      <p className="text-[13px] text-muted mb-4">Hay dos perfiles. El <b>jefe</b> administra todo: precios, costos, reportes, equipo y bodegas. El <b>vendedor</b> vende, cobra, maneja su caja y fiados. Nadie inicia sesión para vender: cada persona, jefe incluido, se identifica con su PIN personal en el equipo compartido y todo queda a su nombre. Solo para entrar al modo administrador el jefe usa su contraseña, así nadie más puede ver precios, costos ni reportes.</p>
      <div className="space-y-2 mb-3">
        {staff.map(s => (
          <button key={s.id} onClick={() => setEditStaff(s)} className="pressable bodega-card w-full p-3.5 flex justify-between items-center text-left">
            <span><span className="block font-bold text-[15px]">{s.name}</span><span className="block text-[12px] text-muted">{ROLE_LABEL[s.role]} · {s.store_id ? stores.find(x => x.id === s.store_id)?.name : 'Todas las bodegas'}</span></span>
            <Icon name="edit" className="w-4 h-4 text-muted" />
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2.5">
        <button className="btn-primary" onClick={() => setEditStaff({ role: 'cashier', store_id: stores[0]?.id ?? null })}><Icon name="plus" className="w-4 h-4" />Vendedor</button>
        <button className="btn-soft" onClick={() => setEditStaff({ role: 'admin', store_id: null })}><Icon name="plus" className="w-4 h-4" />Jefe</button>
      </div>
      {editStaff && <StaffSheet init={editStaff} onClose={() => setEditStaff(null)} />}
    </div>
  )
}

function StoreSheet({ onClose }: { onClose: () => void }) {
  const [n, setN] = useState(''); const [c, setC] = useState('')
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Agregar bodega</h3>
      <p className="text-[13px] text-muted mb-3">Se suma {clp(PLAN_PRICE_PER_STORE)} al mes a tu plan.</p>
      <div className="space-y-3 mb-4"><Field label="Nombre"><input className="inp" value={n} onChange={e => setN(e.target.value)} /></Field><Field label="Comuna"><input className="inp" value={c} onChange={e => setC(e.target.value)} /></Field></div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={async () => { if (!n.trim()) return toast('Escribe el nombre', 'coral'); const err = await useApp.getState().addStore(n.trim(), c.trim()); if (err) return toast(err, 'coral'); toast('Bodega agregada'); onClose() }}>Agregar</button></div>
    </Sheet>
  )
}

function StaffSheet({ init, onClose }: { init: Partial<Staff>; onClose: () => void }) {
  const stores = useApp(s => s.stores).filter(s => s.active)
  const me = useApp(s => s.staffId)
  const [name, setName] = useState(init.name ?? ''); const [pin, setPin] = useState(''); const [pass, setPass] = useState('')
  const [role, setRole] = useState(init.role ?? 'cashier'); const [store, setStore] = useState<string>(init.store_id ?? '')
  const isNew = !init.id
  const save = async () => {
    if (!name.trim()) return toast('Escribe el nombre', 'coral')
    if ((isNew || pin) && !/^\d{4}$/.test(pin)) return toast('El PIN debe tener 4 números', 'coral')
    if (role !== 'cashier' && (isNew || pass) && pass.length < 6) return toast('La contraseña debe tener al menos 6 caracteres', 'coral')
    if (role === 'cashier' && !store) return toast('Elige la bodega del vendedor', 'coral')
    const err = await useApp.getState().saveStaff({ id: init.id, name: name.trim(), role, store_id: role === 'cashier' ? store : store || null, pin: pin || undefined, password: role !== 'cashier' ? pass || undefined : undefined })
    if (err) return toast(err, 'coral')
    toast('Guardado'); onClose()
  }
  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-3">{isNew ? 'Nuevo usuario' : 'Editar usuario'}</h3>
      <div className="space-y-3 mb-4">
        <Field label="Nombre"><input className="inp" value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={isNew ? 'PIN de venta (4 números, único)' : 'Nuevo PIN de venta (déjalo vacío para no cambiarlo)'}><input className="inp" inputMode="numeric" maxLength={4} value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} /></Field>
        {role !== 'cashier' && <Field label={isNew ? 'Contraseña de jefe (mín. 6 caracteres)' : 'Nueva contraseña de jefe (déjala vacía para no cambiarla)'}><input className="inp" type="password" autoComplete="new-password" value={pass} onChange={e => setPass(e.target.value)} /></Field>}
        {init.role !== 'owner' && (
          <div className="grid grid-cols-2 gap-2.5">
            <Field label="Rol"><select className="inp" value={role} onChange={e => setRole(e.target.value as Staff['role'])}><option value="cashier">Vendedor</option><option value="admin">Jefe</option></select></Field>
            <Field label="Bodega"><select className="inp" value={store} onChange={e => setStore(e.target.value)}>{role === 'admin' && <option value="">Todas</option>}{stores.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
          </div>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" onClick={save}>Guardar</button></div>
      {!isNew && init.role !== 'owner' && init.id !== me && <button className="btn-coral w-full mt-2.5" onClick={async () => { const err = await useApp.getState().deactivateStaff(init.id!); if (err) return toast(err, 'coral'); onClose() }}>Desactivar usuario</button>}
    </Sheet>
  )
}
