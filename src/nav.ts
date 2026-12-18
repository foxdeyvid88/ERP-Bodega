import type { Role } from './lib/types'

export type NavId = 'vender' | 'caja' | 'ventas' | 'inventario' | 'productos' | 'traspasos' | 'compras' | 'recepcion' | 'clientes' | 'reportes' | 'bodegas' | 'config' | 'equipo'

export interface NavItem { id: NavId; label: string; short?: string; icon: string; boss?: boolean }
export interface NavBlock { title: string; items: NavItem[] }

/** Menú por bloques. `boss` = solo el jefe. El vendedor solo ve lo que necesita para atender. */
export const NAV: NavBlock[] = [
  { title: 'Mesón', items: [
    { id: 'vender', label: 'Punto de venta', short: 'Vender', icon: 'vender' },
    { id: 'caja', label: 'Caja y turnos', short: 'Caja', icon: 'caja' },
    { id: 'ventas', label: 'Ventas', icon: 'receipt' },
    { id: 'clientes', label: 'Clientes y fiados', short: 'Clientes', icon: 'fiado' },
  ] },
  { title: 'Mercadería', items: [
    { id: 'inventario', label: 'Inventario', icon: 'productos' },
    { id: 'recepcion', label: 'Recepción', icon: 'truck' },
    { id: 'traspasos', label: 'Movimientos', icon: 'swap' },
    { id: 'compras', label: 'Pedidos a proveedores', icon: 'compras', boss: true },
  ] },
  { title: 'Administración', items: [
    { id: 'reportes', label: 'Análisis y reportes', icon: 'panel', boss: true },
    { id: 'bodegas', label: 'Mis bodegas', icon: 'building', boss: true },
    { id: 'config', label: 'Configuración', short: 'Config.', icon: 'settings', boss: true },
    { id: 'equipo', label: 'Equipo y roles', icon: 'users', boss: true },
  ] },
]

export const isBossRole = (r: Role) => r !== 'cashier'
export const visibleNav = (role: Role): NavBlock[] =>
  NAV.map(b => ({ ...b, items: b.items.filter(i => !i.boss || isBossRole(role)) })).filter(b => b.items.length)
/** Accesos fijos de la barra inferior en el teléfono; el resto va en «Más». */
export const bottomIds = (role: Role): NavId[] => ['vender', 'caja', 'ventas', 'inventario']

/** Cada sección de Bodega es una pantalla de Inventario con su pestaña elegida. */
export const INV_SHORTCUT: Partial<Record<NavId, 'productos' | 'recibir' | 'movimientos' | 'compras'>> = { productos: 'productos', recepcion: 'recibir', traspasos: 'movimientos', compras: 'compras' }

/** Al revés: qué ítem del menú corresponde a cada pestaña de Inventario. */
export const INV_NAV: Record<'productos' | 'recibir' | 'movimientos' | 'compras', NavId> = { productos: 'inventario', recibir: 'recepcion', movimientos: 'traspasos', compras: 'compras' }
