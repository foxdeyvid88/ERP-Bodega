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
          <p className="text-[13px] text-muted mb-3">Las cuentas y bodegas las abre el equipo de SYNTECH. Déjanos tus datos y te contactamos.</p>
          <div className="space-y-3 mb-4">
            <Field label="Tu nombre"><input className="inp" value={f.nombre} onChange={set('nombre')} /></Field>
            <Field label="Nombre del negocio"><input className="inp" value={f.negocio} onChange={set('negocio')} /></Field>
            <div className="grid grid-cols-2 gap-2.5">
              <Field label="Teléfono"><input className="inp" inputMode="tel" value={f.telefono} onChange={set('telefono')} placeholder="+56 9…" /></Field>
              <Field label="Correo"><input className="inp" type="email" value={f.correo} onChange={set('correo')} /></Field>
            </div>
            <Field label="Mensaje (opcional)"><textarea className="inp !py-2.5 min-h-[72px]" value={f.mensaje} onChange={set('mensaje')} placeholder="Cuántas bodegas, comuna, dudas…" /></Field>
          </div>
          <div className="grid grid-cols-2 gap-2.5"><button className="btn-ghost" onClick={onClose}>Cancelar</button><button className="btn-primary" disabled={busy} onClick={send}>{busy ? 'Enviando…' : 'Enviar solicitud'}</button></div>
        </>
      )}
    </Sheet>
  )
}
