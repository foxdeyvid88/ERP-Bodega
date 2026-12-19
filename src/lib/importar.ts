/** Carga inicial de productos desde Excel o CSV: lectura de la tabla, validación y vista previa. Sin dependencias. */

export interface ImportRow {
  line: number
  barcode: string
  name: string
  unit: 'unid.' | 'kg'
  price: number
  cost: number
  stock: number
  min: number
  /** nuevo = se crea; actualiza = ya existía (por código de barras) y se le cambian nombre, precio y costo; error = se omite. */
  status: 'nuevo' | 'actualiza' | 'error'
  error?: string
  /** id del producto existente cuando status = actualiza */
  existingId?: string
}

export const MAX_FILAS = 2000

/** Separa texto pegado desde Excel (tabulaciones) o un CSV (; o ,), respetando comillas. */
export function parseTable(text: string): string[][] {
  const t = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n')
  const firstLine = t.split('\n').find(l => l.trim()) ?? ''
  const count = (c: string) => firstLine.split(c).length - 1
  const delim = ['\t', ';', ','].reduce((best, c) => (count(c) > count(best) ? c : best), ';')
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  for (let i = 0; i < t.length; i++) {
    const ch = t[i]
    if (quoted) {
      if (ch === '"' && t[i + 1] === '"') { cell += '"'; i++ } else if (ch === '"') quoted = false; else cell += ch
    } else if (ch === '"') quoted = true
    else if (ch === delim) { row.push(cell); cell = '' }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = '' }
    else cell += ch
  }
  row.push(cell); rows.push(row)
  return rows.map(r => r.map(c => c.trim())).filter(r => r.some(c => c !== ''))
}

/** Número en formato chileno: «$1.490», «1.490,50», «2,5», «1490». */
export function parseNumber(raw: string): number | null {
  let s = raw.replace(/[$\s]/g, '')
  if (!s) return null
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '').replace(',', '.')
  else if (s.includes(',')) s = s.replace(',', '.')
  else if (/^\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, '')
  if (!/^-?\d*\.?\d+$/.test(s)) return null
  return parseFloat(s)
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')
const ALIAS: Record<'barcode' | 'name' | 'price' | 'cost' | 'stock' | 'min' | 'unit', string[]> = {
  barcode: ['codigo', 'codigodebarras', 'codigobarras', 'barras', 'ean', 'cod', 'sku', 'codigointerno'],
  name: ['nombre', 'producto', 'descripcion', 'detalle', 'articulo'],
  price: ['precio', 'precioventa', 'preciodeventa', 'venta', 'pvp', 'valor'],
  cost: ['costo', 'preciocompra', 'preciodecompra', 'compra', 'costounitario'],
  stock: ['stock', 'cantidad', 'existencia', 'existencias', 'inventario', 'unidades'],
  min: ['minimo', 'stockminimo', 'stockmin', 'min', 'alerta'],
  unit: ['unidad', 'tipo', 'medida', 'um'],
}
export const PLANTILLA = [['Código de barras', 'Nombre', 'Unidad', 'Precio de venta', 'Costo', 'Stock', 'Stock mínimo'], ['7801234567890', 'Pan amasado', 'kg', '2400', '1500', '18', '5'], ['7809876543210', 'Leche entera 1 L', 'unidad', '1190', '850', '24', '6']]

export interface ExistingProduct { id: string; barcode: string }

/** Convierte la tabla en filas validadas. `existing` = productos de la bodega (activos o archivados) para detectar los que ya están. */
export function buildImport(table: string[][], existing: ExistingProduct[]): { rows: ImportRow[]; problem?: string } {
  if (table.length < 2) return { rows: [], problem: 'No encontré filas. La primera fila debe tener los títulos de las columnas.' }
  const head = table[0].map(norm)
  const col = {} as Record<keyof typeof ALIAS, number>
  for (const k of Object.keys(ALIAS) as (keyof typeof ALIAS)[]) col[k] = head.findIndex(h => ALIAS[k].includes(h))
  if (col.name < 0) return { rows: [], problem: 'Falta la columna «Nombre». Revisa que la primera fila tenga los títulos (por ejemplo: Código de barras, Nombre, Precio de venta, Stock).' }
  if (col.price < 0) return { rows: [], problem: 'Falta la columna «Precio de venta».' }
  const body = table.slice(1)
  if (body.length > MAX_FILAS) return { rows: [], problem: `Son demasiadas filas (${body.length}). Carga hasta ${MAX_FILAS} por vez.` }
  const byCode = new Map(existing.filter(e => e.barcode).map(e => [e.barcode, e.id]))
  const seen = new Set<string>()
  const get = (r: string[], k: keyof typeof ALIAS) => (col[k] >= 0 ? (r[col[k]] ?? '') : '')
  const rows = body.map((r, i): ImportRow => {
    const barcode = get(r, 'barcode').replace(/\s/g, '')
    const name = get(r, 'name').slice(0, 80)
    const price = parseNumber(get(r, 'price'))
    const costN = get(r, 'cost') ? parseNumber(get(r, 'cost')) : 0
    const stockN = get(r, 'stock') ? parseNumber(get(r, 'stock')) : 0
    const minN = get(r, 'min') ? parseNumber(get(r, 'min')) : 5
    const u = norm(get(r, 'unit'))
    const unit: 'unid.' | 'kg' = ['kg', 'kilo', 'kilos', 'kilogramo', 'granel', 'porkilo'].includes(u) ? 'kg' : 'unid.'
    const base = { line: i + 2, barcode, name, unit, price: Math.round(price ?? 0), cost: Math.round(costN ?? 0), stock: Math.round((stockN ?? 0) * 1000) / 1000, min: minN ?? 5 }
    const bad = (error: string): ImportRow => ({ ...base, status: 'error', error })
    if (!name) return bad('Falta el nombre')
    if (price == null || price <= 0) return bad('El precio debe ser mayor a 0')
    if (costN == null || costN < 0) return bad('El costo no es válido')
    if (stockN == null || stockN < 0) return bad('El stock no es válido')
    if (minN == null || minN < 0) return bad('El stock mínimo no es válido')
    if (barcode) {
      if (seen.has(barcode)) return bad('El código de barras está repetido en el archivo')
      seen.add(barcode)
      const id = byCode.get(barcode)
      if (id) return { ...base, status: 'actualiza', existingId: id }
    }
    return { ...base, status: 'nuevo' }
  })
  return { rows }
}

export const toTemplateCsv = () => '\uFEFF' + PLANTILLA.map(r => r.join(';')).join('\r\n')
