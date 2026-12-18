import { lazy, Suspense } from 'react'
import { Icon } from '../ui/kit'
import { useApp, selectStaff } from '../state/store'
import Productos from './Productos'
import Recepcion from './Recepcion'
const Movimientos = lazy(() => import('./Traspasos'))
const Compras = lazy(() => import('./Compras'))

export type InvTab = 'productos' | 'recibir' | 'movimientos' | 'compras'

/** Inventario en una sola sección: lo que hay, lo que llega, lo que se movió y (jefe) lo que se pide a proveedores. */
export default function Inventario({ tab, setTab }: { tab: InvTab; setTab: (t: InvTab) => void }) {
  const boss = useApp(selectStaff).role !== 'cashier'
  const tabs: { id: InvTab; label: string; title: string; icon: string; hint: string }[] = [
    { id: 'productos', label: 'Productos', title: 'Inventario', icon: 'productos', hint: 'Lo que tienes y cuánto te queda' },
    { id: 'recibir', label: 'Recibir', title: 'Recepción', icon: 'boxplus', hint: 'Anota la mercadería que te llegó' },
    { id: 'movimientos', label: 'Movimientos', title: 'Movimientos', icon: 'swap', hint: 'Pérdidas, envíos a otra bodega e historial' },
    ...(boss ? [{ id: 'compras' as InvTab, label: 'Pedidos', title: 'Pedidos a proveedores', icon: 'compras', hint: 'Lo que le pides a tus proveedores y lo que les debes' }] : []),
  ]
  const cur = tabs.find(t => t.id === tab) ?? tabs[0]
  return (
    <div className="max-w-4xl mx-auto">
      <div className="sticky top-0 z-10 bg-canvas/95 backdrop-blur px-5 pt-3 pb-2">
        <h1 className="text-[26px] font-extrabold leading-tight">{cur.title}</h1>
        <p className="text-[13px] text-muted font-medium mb-2.5">{cur.hint}</p>
        <div className="grid gap-1.5 md:hidden" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }} role="tablist">
          {tabs.map(t => (
            <button key={t.id} role="tab" aria-selected={cur.id === t.id} onClick={() => setTab(t.id)}
              className={`pressable min-h-[52px] rounded-2xl flex flex-col items-center justify-center gap-0.5 text-[12px] font-bold border-2 ${cur.id === t.id ? 'bg-electric border-electric text-white shadow-float' : 'bg-white border-line text-muted'}`}>
              <Icon name={t.icon} className="w-[18px] h-[18px]" />{t.label}
            </button>
          ))}
        </div>
      </div>
      <Suspense fallback={<p className="p-6 text-muted font-bold">Cargando…</p>}>
        {cur.id === 'productos' && <Productos />}
        {cur.id === 'recibir' && <Recepcion />}
        {cur.id === 'movimientos' && <div className="px-5 pt-2"><Movimientos /></div>}
        {cur.id === 'compras' && boss && <div className="px-5 pt-2"><Compras /></div>}
      </Suspense>
    </div>
  )
}
