import { useState } from 'react'
import { useApp, selectStore } from '../state/store'
import { Field, toast } from '../ui/kit'
import { clp } from '../lib/format'

/** Configuración de la bodega activa. Solo para el jefe. */
export default function Config() {
  const store = useApp(selectStore)!
  const [cupo, setCupo] = useState(store.cupo_fiado_defecto == null ? '' : String(store.cupo_fiado_defecto))
  const guardar = () => {
    const n = cupo.trim() === '' ? null : parseInt(cupo, 10)
    useApp.getState().saveStoreConfig(store.id, n)
    toast('Configuración guardada')
  }
  return (
    <div className="px-5 pt-3 pb-10 max-w-xl mx-auto">
      <h1 className="text-[26px] font-extrabold">Configuración</h1>
      <p className="text-[13px] text-muted font-medium mb-4">{store.name}{store.comuna ? ` · ${store.comuna}` : ''}</p>
      <section className="bodega-card p-4 space-y-3">
        <h2 className="text-[15px] font-extrabold">Fiados</h2>
        <Field label="Cupo máximo de fiado para clientes nuevos (CLP)">
          <input className="inp !text-[18px] !font-extrabold" inputMode="numeric" value={cupo} onChange={e => setCupo(e.target.value.replace(/\D/g, ''))} placeholder="Sin tope" />
        </Field>
        <p className="text-[12px] text-muted">{cupo ? `Cada cliente nuevo podrá deber hasta ${clp(parseInt(cupo, 10))}.` : 'Sin tope: los clientes nuevos pueden deber cualquier monto.'} Después puedes cambiar el cupo de cada cliente en Clientes y fiados.</p>
        <button className="btn-primary w-full" onClick={guardar}>Guardar</button>
      </section>
    </div>
  )
}
