import { useState } from 'react'
import { Field, Sheet, toast } from './kit'
import { enviarSolicitud, type Solicitud } from '../lib/contacto'

const TITULO: Record<Solicitud['tipo'], string> = { cuenta_nueva: 'Quiero una cuenta', bodega_nueva: 'Quiero abrir una bodega nueva', ayuda: 'Necesito ayuda' }

/** Formulario para contactar a SYNTECH: las cuentas y bodegas nuevas las abrimos nosotros. */
export function ContactoSheet({ tipo, negocio = '', correo = '', onClose }: { tipo: Solicitud['tipo']; negocio?: string; correo?: string; onClose: () => void }) {
  const [f, setF] = useState({ nombre: '', negocio, telefono: '', correo, mensaje: '' }); const [busy, setBusy] = useState(false); const [ok, setOk] = useState(false)
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value })
  const send = async () => {
    if (!f.nombre.trim() || !f.negocio.trim()) return toast('Escribe tu nombre y el de tu negocio', 'coral')
    if (!f.telefono.trim() && !f.correo.trim()) return toast('Déjanos un teléfono o un correo para responderte', 'coral')
    setBusy(true); const err = await enviarSolicitud({ tipo, ...f }); setBusy(false)
    if (err) return toast(err, 'coral')
    setOk(true)
  }
  return (
    <Sheet open onClose={onClose}>
      {ok ? (
        <div className="text-center py-4">
          <h3 className="text-[20px] font-extrabold mb-1">¡Solicitud enviada!</h3>
          <p className="text-[14px] text-muted mb-4">El equipo de SYNTECH te contactará pronto para dejar todo listo.</p>
          <button className="btn-primary w-full" onClick={onClose}>Listo</button>
        </div>
      ) : (
        <>
          <h3 className="text-[20px] font-extrabold mb-1">{TITULO[tipo]}</h3>
          <p className="text-[13px] text-muted mb-3">{tipo === 'bodega_nueva' ? 'Para abrir otra bodega en tu cuenta, cuéntanos cuál. ' : 'Las cuentas las abre el equipo de SYNTECH. '}Llena este formulario y <b>te contactamos para dejar todo listo</b> (normalmente dentro de un día hábil). No tiene costo enviarlo.</p>
          <div className="space-y-3 mb-4">
            <Field label="Tu nombre"><input className="inp" autoComplete="name" value={f.nombre} onChange={set('nombre')} placeholder="Ej: Rosa Pérez" /></Field>
            <Field label="Nombre de tu negocio"><input className="inp" value={f.negocio} onChange={set('negocio')} placeholder="Ej: Almacén Doña Rosa" /></Field>
            <div>
              <p className="text-[12px] text-muted font-medium mb-1.5">¿Cómo te contactamos? Con uno de los dos basta.</p>
              <div className="grid grid-cols-2 gap-2.5">
                <Field label="Teléfono o WhatsApp"><input className="inp" inputMode="tel" autoComplete="tel" value={f.telefono} onChange={set('telefono')} placeholder="+56 9 1234 5678" /></Field>
                <Field label="Correo"><input className="inp" type="email" autoComplete="email" value={f.correo} onChange={set('correo')} placeholder="tu@correo.cl" /></Field>
              </div>
            </div>
            <Field label="Cuéntanos más (opcional)"><textarea className="inp !py-2.5 min-h-[72px]" value={f.mensaje} onChange={set('mensaje')} placeholder={tipo === 'bodega_nueva' ? 'Nombre y comuna de la bodega nueva' : 'Cuántas bodegas tienes, en qué comuna, dudas…'} /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy} onClick={send}>{busy ? 'Enviando…' : 'Enviar solicitud'}</button></div>
        </>
      )}
    </Sheet>
  )
}
