import { supabase } from './supabase'
import { friendlyError } from './errors'

export const WHATSAPP_SYNTECH = '' // opcional: número de contacto de SYNTECH (ej. 56912345678)

export interface Solicitud { tipo: 'cuenta_nueva' | 'bodega_nueva' | 'ayuda'; nombre: string; negocio: string; telefono: string; correo: string; mensaje: string }

/** Envía una solicitud a SYNTECH (no requiere sesión). Devuelve un mensaje de error o null. */
export async function enviarSolicitud(s: Solicitud): Promise<string | null> {
  if (!supabase) return null // modo demo: no hay a dónde enviar
  const { error } = await supabase.rpc('solicitar_contacto', { p_tipo: s.tipo, p_nombre: s.nombre, p_negocio: s.negocio, p_telefono: s.telefono, p_correo: s.correo, p_mensaje: s.mensaje })
  return error ? friendlyError(error.message) : null
}
