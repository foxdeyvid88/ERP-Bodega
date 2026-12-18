import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined

// El correo de invitación o de recuperación vuelve a la app con datos en el «#» de la dirección.
// Se leen antes de crear el cliente, porque supabase-js los consume y limpia la dirección.
const hashParams = new URLSearchParams(typeof window === 'undefined' ? '' : window.location.hash.replace(/^#/, ''))
export const linkType = hashParams.get('type')
export const linkError = hashParams.get('error_description')
/** true si la persona llegó desde un correo de invitación o de recuperación y debe elegir su contraseña. */
export const needsPassword = linkType === 'invite' || linkType === 'recovery'

export const cloudConfigured = Boolean(url && key)
export const supabase = cloudConfigured ? createClient(url!, key!, { auth: { persistSession: true, autoRefreshToken: true } }) : null
