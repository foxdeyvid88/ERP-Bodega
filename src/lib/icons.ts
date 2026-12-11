// Íconos de producto livianos (SVG, sin fotos) elegidos por palabra clave del nombre.
export const PRODUCT_ICONS = ['pan', 'leche', 'huevos', 'bebida', 'arroz', 'aceite', 'cafe', 'generico'] as const
export function guessIcon(name: string): string {
  const n = name.toLowerCase()
  if (/pan|marraqueta|hallulla/.test(n)) return 'pan'
  if (/leche|yogur|yoghurt/.test(n)) return 'leche'
  if (/huevo/.test(n)) return 'huevos'
  if (/bebida|cola|jugo|agua|cerveza|gaseosa/.test(n)) return 'bebida'
  if (/arroz|azúcar|azucar|harina|fideo|sal\b/.test(n)) return 'arroz'
  if (/aceite/.test(n)) return 'aceite'
  if (/café|cafe|té\b|te\b/.test(n)) return 'cafe'
  return 'generico'
}
