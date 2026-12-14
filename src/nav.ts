import type { Role } from './lib/types'

export type NavId = 'resumen' | 'vender' | 'caja' | 'productos' | 'traspasos' | 'compras' | 'clientes' | 'reportes' | 'bodegas' | 'equipo'

export interface NavItem { id: NavId; label: string; short?: string; icon: string; boss?: boolean }
export interface NavBlock { title: string; items: NavItem[] }

/** Menú por bloques. `boss` = solo el jefe. El vendedor solo ve lo que necesita para atender. */
export const NAV: NavBlock[] = [
  { title: 'Operación', items: [
    { id: 'resumen', label: 'Resumen', icon: 'resumen', boss: true },
    { id: 'vender', label: 'Punto de venta', short: 'Vender', icon: 'vender' },
    { id: 'caja', label: 'Caja y turnos', short: 'Caja', icon: 'caja' },
  ] },
  { title: 'Inventario', items: [
    { id: 'productos', label: 'Productos y stock', short: 'Productos', icon: 'productos' },
    { id: 'traspasos', label: 'Traspasos', icon: 'truck' },
    { id: 'compras', label: 'Compras y proveedores', short: 'Compras', icon: 'compras', boss: true },
  ] },
  { title: 'Comercial', items: [
    { id: 'clientes', label: 'Clientes y fiados', short: 'Clientes', icon: 'fiado' },
    { id: 'reportes', label: 'Análisis y reportes', icon: 'panel', boss: true },
  ] },
  { title: 'Administración', items: [
    { id: 'bodegas', label: 'Mis bodegas', icon: 'building', boss: true },
    { id: 'equipo', label: 'Equipo y roles', icon: 'users', boss: true },
  ] },
]

export const isBossRole = (r: Role) => r !== 'cashier'
export const visibleNav = (role: Role): NavBlock[] =>
  NAV.map(b => ({ ...b, items: b.items.filter(i => !i.boss || isBossRole(role)) })).filter(b => b.items.length)
/** Accesos fijos de la barra inferior en el teléfono; el resto va en «Más». */
export const bottomIds = (role: Role): NavId[] => (isBossRole(role) ? ['resumen', 'vender', 'caja', 'productos'] : ['vender', 'caja', 'productos', 'clientes'])
