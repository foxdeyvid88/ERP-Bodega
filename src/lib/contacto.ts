import { supabase } from './supabase'
import { friendlyError } from './errors'

export interface Solicitud { tipo: 'cuenta_nueva' | 'bodega_nueva' | 'ayuda'; nombre: string; negocio: string; telefono: string; correo: string; mensaje: string }

const ASUNTO: Record<Solicitud['tipo'], string> = { cuenta_nueva: 'Solicitud de cuenta nueva', bodega_nueva: 'Solicitud de bodega nueva', ayuda: 'Solicitud de ayuda' }

/** Destino del aviso por correo: el correo de SYNTECH o el alias que entrega FormSubmit al activarlo. Se configura en el hosting (no va en el repositorio). */
const DESTINO = (import.meta.env.VITE_SOLICITUDES_EMAIL as string | undefined)?.trim()

async function avisarPorCorreo(s: Solicitud): Promise<boolean> {
  if (!DESTINO) return false
  try {
    const r = await fetch(`https://formsubmit.co/ajax/${encodeURIComponent(DESTINO)}`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ _subject: `SYNTECH Bodega · ${ASUNTO[s.tipo]}: ${s.negocio}`, _template: 'table', _captcha: 'false', Tipo: ASUNTO[s.tipo], Nombre: s.nombre, Negocio: s.negocio, Telefono: s.telefono || '—', Correo: s.correo || '—', Mensaje: s.mensaje || '—' }),
    })
    return r.ok
  } catch { return false }
}

/** Envía una solicitud a SYNTECH (no requiere sesión): se guarda en la base y, si está configurado, llega también por correo. Devuelve un mensaje de error o null. */
export async function enviarSolicitud(s: Solicitud): Promise<string | null> {
  const correo = avisarPorCorreo(s)
  if (!supabase) return (await correo) || !DESTINO ? null : 'No pudimos enviar la solicitud. Intenta de nuevo en un rato.'
  const { error } = await supabase.rpc('solicitar_contacto', { p_tipo: s.tipo, p_nombre: s.nombre, p_negocio: s.negocio, p_telefono: s.telefono, p_correo: s.correo, p_mensaje: s.mensaje })
  if (error && !(await correo)) return friendlyError(error.message) // falló todo
  return null
}
