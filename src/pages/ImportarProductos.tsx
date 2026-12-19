import { useMemo, useRef, useState } from 'react'
import { useApp } from '../state/store'
import { Icon, Sheet, toast } from '../ui/kit'
import { buildImport, parseTable, toTemplateCsv } from '../lib/importar'
import { clp, qtyLabel } from '../lib/format'

/** Carga inicial de productos: archivo de Excel guardado como CSV, o celdas copiadas y pegadas desde Excel. */
export default function ImportarProductos({ onClose }: { onClose: () => void }) {
  const storeId = useApp(s => s.deviceStoreId)
  const products = useApp(s => s.products)
  const [text, setText] = useState(''); const [fileName, setFileName] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const existing = useMemo(() => products.filter(p => p.store_id === storeId).map(p => ({ id: p.id, barcode: p.barcode })), [products, storeId])
  const res = useMemo(() => (text.trim() ? buildImport(parseTable(text), existing) : null), [text, existing])
  const rows = res?.rows ?? []
  const nuevos = rows.filter(r => r.status === 'nuevo').length, actualiza = rows.filter(r => r.status === 'actualiza').length
  const errores = rows.filter(r => r.status === 'error')

  const onFile = async (f?: File) => {
    if (!f) return
    if (/\.xlsx?$/i.test(f.name)) return toast('Ese es un archivo de Excel. Ábrelo y usa Archivo → Guardar como → CSV, o copia las celdas y pégalas aquí.', 'warn')
    setFileName(f.name); setText(await f.text())
  }
  const plantilla = () => {
    const url = URL.createObjectURL(new Blob([toTemplateCsv()], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a'); a.href = url; a.download = 'plantilla-productos.csv'; a.click(); URL.revokeObjectURL(url)
  }
  const cargar = () => {
    const r = useApp.getState().importProducts(rows)
    if (!r.created && !r.updated) return toast('No hay nada que cargar', 'coral')
    toast(`${r.created} productos nuevos${r.updated ? ` y ${r.updated} actualizados` : ''}`)
    onClose()
  }

  return (
    <Sheet open onClose={onClose}>
      <h3 className="text-[20px] font-extrabold mb-1">Cargar productos que ya tienes</h3>
      <p className="text-[13px] text-muted font-medium mb-3">Sube tu lista de productos y su stock para no escribirlos uno por uno. Sirve cuando recién empiezas a usar Bodega.</p>

      <ol className="text-[13px] space-y-1.5 mb-3 list-decimal pl-5 font-medium">
        <li>Descarga la plantilla y llénala en Excel: código de barras, nombre, unidad (<b>kg</b> o unidad), precio de venta, costo, stock y stock mínimo. Solo nombre y precio son obligatorios.</li>
        <li>Guárdala como <b>CSV</b> (Archivo → Guardar como) y súbela aquí. También puedes copiar las celdas en Excel y pegarlas abajo.</li>
      </ol>
      <div className="flex flex-wrap gap-2 mb-3">
        <button className="btn-ghost !min-h-[44px] text-[13px]" onClick={plantilla}><Icon name="download" className="w-4 h-4" />Descargar plantilla</button>
        <button className="btn-soft !min-h-[44px] text-[13px]" onClick={() => file.current?.click()}><Icon name="file" className="w-4 h-4" />{fileName ? fileName : 'Subir archivo CSV'}</button>
        <input ref={file} type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" className="hidden" onChange={e => { void onFile(e.target.files?.[0]); e.target.value = '' }} />
      </div>
      <textarea className="inp !min-h-[88px] font-mono text-[12px]" placeholder="…o pega aquí las celdas copiadas desde Excel (con la fila de títulos)" value={text} onChange={e => { setText(e.target.value); setFileName('') }} />

      {res?.problem && <p className="mt-3 text-[13px] font-bold text-crit bg-critSoft rounded-xl p-3">{res.problem}</p>}
      {rows.length > 0 && (
        <div className="mt-3 space-y-2.5">
          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl bg-electricSoft p-2.5"><p className="text-[22px] font-extrabold text-electricDark">{nuevos}</p><p className="text-[11px] font-bold text-muted">Nuevos</p></div>
            <div className="rounded-xl bg-canvas p-2.5"><p className="text-[22px] font-extrabold">{actualiza}</p><p className="text-[11px] font-bold text-muted">Ya existen</p></div>
            <div className={`rounded-xl p-2.5 ${errores.length ? 'bg-critSoft' : 'bg-canvas'}`}><p className={`text-[22px] font-extrabold ${errores.length ? 'text-crit' : ''}`}>{errores.length}</p><p className="text-[11px] font-bold text-muted">Con error</p></div>
          </div>
          {actualiza > 0 && <p className="text-[12px] text-muted font-medium">Los que ya existen (mismo código de barras) se actualizan en nombre, precio y costo. Su stock no cambia; para corregirlo usa Conteo.</p>}
          {errores.length > 0 && (
            <div className="rounded-xl border border-crit/30 p-3 text-[12px] space-y-0.5 max-h-32 overflow-y-auto">
              <p className="font-extrabold text-crit mb-1">Estas filas no se cargarán:</p>
              {errores.slice(0, 20).map(r => <p key={r.line}>Fila {r.line}{r.name ? ` (${r.name})` : ''}: {r.error}</p>)}
              {errores.length > 20 && <p className="text-muted">…y {errores.length - 20} más.</p>}
            </div>
          )}
          <div className="rounded-xl border border-line overflow-hidden">
            {rows.filter(r => r.status !== 'error').slice(0, 6).map(r => (
              <div key={r.line} className="flex items-center justify-between gap-2 px-3 py-2 text-[12px] border-b border-canvas last:border-0">
                <span className="min-w-0 truncate font-bold">{r.name}</span>
                <span className="shrink-0 text-muted">{clp(r.price)}{r.unit === 'kg' ? '/kg' : ''} · stock {qtyLabel(r.stock)}</span>
              </div>
            ))}
            {nuevos + actualiza > 6 && <p className="px-3 py-2 text-[12px] text-muted">…y {nuevos + actualiza - 6} más</p>}
          </div>
        </div>
      )}
      <div className="grid grid-cols-2 gap-2 mt-4">
        <button className="btn-ghost" onClick={onClose}>Cancelar</button>
        <button className="btn-primary" disabled={nuevos + actualiza === 0} onClick={cargar}>{nuevos + actualiza ? `Cargar ${nuevos + actualiza}` : 'Cargar'}</button>
      </div>
    </Sheet>
  )
}
