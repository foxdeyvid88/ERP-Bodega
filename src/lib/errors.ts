// Mensajes del servidor (RPC) traducidos para el usuario.
const MAP: Record<string, string> = {
  sesion_invalida: 'Tu turno venció. Vuelve a ingresar con tu PIN.',
  no_autenticado: 'Tu sesión expiró. Inicia sesión de nuevo.',
  sin_permiso: 'No tienes permiso para hacer esto.',
  caja_cerrada: 'La caja está cerrada. Ábrela para vender.',
  caja_ya_abierta: 'Esta bodega ya tiene una caja abierta.',
  efectivo_insuficiente: 'El efectivo recibido no alcanza para el total.',
  carrito_invalido: 'El carrito no es válido.',
  producto_invalido: 'Un producto del carrito ya no existe en esta bodega.',
  cliente_invalido: 'El cliente no existe o está inactivo.',
  bodega_invalida: 'La bodega no es válida.',
  pin_invalido: 'El PIN debe tener entre 4 y 6 números.',
  dato_invalido: 'Hay un dato inválido en el formulario.',
  no_existe: 'No se encontró el registro.',
  id_en_uso: 'Conflicto de identificador. Intenta de nuevo.',
}
export function friendlyError(msg: string): string {
  for (const k of Object.keys(MAP)) if (msg.includes(k)) return MAP[k]
  return msg
}
export const isNetworkError = (msg: string) => msg.startsWith('network') || /fetch|network|Failed to/i.test(msg)
