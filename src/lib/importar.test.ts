import { describe, expect, it } from 'vitest'
import { buildImport, parseNumber, parseTable } from './importar'

describe('carga inicial', () => {
  it('lee CSV con ; y comillas', () => {
    expect(parseTable('Nombre;Precio\n"Pan; amasado";2400\n')).toEqual([['Nombre', 'Precio'], ['Pan; amasado', '2400']])
  })
  it('lee lo pegado desde Excel (tabulaciones)', () => {
    expect(parseTable('Nombre\tPrecio\nLeche\t1190')).toEqual([['Nombre', 'Precio'], ['Leche', '1190']])
  })
  it('números chilenos', () => {
    expect(parseNumber('$1.490')).toBe(1490)
    expect(parseNumber('1.490,50')).toBe(1490.5)
    expect(parseNumber('2,5')).toBe(2.5)
    expect(parseNumber('abc')).toBeNull()
    expect(parseNumber('')).toBeNull()
  })
  const tabla = parseTable('Código de barras;Producto;Unidad;Precio;Costo;Cantidad\n111;Pan;kg;2.400;1.500;18\n222;Leche;;1190;850;24\n111;Pan repetido;;100;50;1\n;Sin precio;;;;3\n333;Arroz;unid;1.490;980;22')
  it('valida y clasifica', () => {
    const { rows, problem } = buildImport(tabla, [{ id: 'x', barcode: '333' }])
    expect(problem).toBeUndefined()
    expect(rows.map(r => r.status)).toEqual(['nuevo', 'nuevo', 'error', 'error', 'actualiza'])
    expect(rows[0]).toMatchObject({ unit: 'kg', price: 2400, cost: 1500, stock: 18 })
    expect(rows[2].error).toMatch(/repetido/)
    expect(rows[4].existingId).toBe('x')
  })
  it('pide las columnas obligatorias', () => {
    expect(buildImport(parseTable('Producto;Stock\nPan;3'), []).problem).toMatch(/Precio/)
    expect(buildImport(parseTable('Precio\n100'), []).problem).toMatch(/Nombre/)
  })
})
