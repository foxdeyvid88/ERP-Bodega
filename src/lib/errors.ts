// Mensajes del servidor (RPC) traducidos para el usuario.
const MAP: Record<string, string> = {
  sesion_invalida: 'Tu turno venció. Vuelve a ingresar con tu PIN.',
  no_autenticado: 'Tu sesión expiró. Inicia sesión de nuevo.',
  clave_invalida: 'La contraseña del jefe debe tener al menos 6 caracteres.',
  pin_en_uso: 'Ese PIN ya lo usa otra persona. Elige otro.',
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
  pago_invalido: 'Los medios de pago no son válidos.',
  pago_no_cuadra: 'Los pagos no suman el total de la venta.',
  descuento_invalido: 'El descuento no es válido.',
  descuento_no_permitido: 'Un vendedor puede dar hasta 10% de descuento. Pide autorización al jefe.',
  cupo_excedido: 'El cliente supera su cupo máximo de crédito.',
  stock_insuficiente: 'No hay stock suficiente en la bodega de origen.',
  estado_invalido: 'Esa operación ya no se puede hacer en el estado actual.',
  proveedor_invalido: 'El proveedor no existe o está inactivo.',
  recepcion_excede: 'Estás recibiendo más de lo pedido.',
  demasiadas_solicitudes: 'Hay muchas solicitudes ahora mismo. Intenta en un rato o escríbenos por WhatsApp.',
  id_en_uso: 'Conflicto de identificador. Intenta de nuevo.',
}
export function friendlyError(msg: string): string {
  for (const k of Object.keys(MAP)) if (msg.includes(k)) return MAP[k]
  return msg
}
export const isNetworkError = (msg: string) => msg.startsWith('network') || /fetch|network|Failed to/i.test(msg)
