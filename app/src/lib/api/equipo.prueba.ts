import { describe, expect, it } from 'vitest'
import {
  categoriasDe,
  filasDeVendedores,
  mapaDeHoras,
  semanasDe,
  tocaAntesDelPin,
  totalesDelEquipo,
  vendedoresAListado,
  type VendedorDelPeriodo,
} from './equipo'

const vendedor = (v: Partial<VendedorDelPeriodo>): VendedorDelPeriodo => ({
  id: 'a', nombre: 'Ana', rol: 'Vendedor', compartida: false,
  ventas: 0, cobrado: 0, devuelto: 0, devoluciones: 0, renglones: 0, dias: 0, clientes: 0,
  ventas_con_cliente: 0, a_cuenta: 0, anuladas: 0, anulado: 0, borradores: 0, en_borrador: 0,
  con_costo: 0, costo: 0, rebajas: 0, rebajado: 0, subas: 0,
  ...v,
})

describe('la tabla de vendedores', () => {
  it('calcula vendido, parte, ticket, productos por venta y por día trabajado', () => {
    const [ana, beto] = filasDeVendedores([
      vendedor({ id: 'a', nombre: 'Ana', ventas: 10, cobrado: 1000, devuelto: 100, renglones: 25, dias: 3 }),
      vendedor({ id: 'b', nombre: 'Beto', ventas: 5, cobrado: 100, dias: 1, renglones: 5 }),
    ])
    expect(ana.vendido).toBe(900)
    expect(ana.parte).toBe(90)
    expect(ana.ticket).toBe(100)
    expect(ana.productos_por_venta).toBe(2.5)
    expect(ana.por_dia).toBe(300)
    expect(beto.parte).toBe(10)
  })

  it('el margen sale sólo de lo que tiene costo cargado, y dice cuánto cubre', () => {
    const [f] = filasDeVendedores([vendedor({ ventas: 1, cobrado: 1000, con_costo: 400, costo: 300, dias: 1 })])
    expect(f.margen).toBe(100)
    expect(f.margen_porcentaje).toBe(25)
    expect(f.cobertura).toBe(40)
  })

  it('la cobertura se mide sobre lo vendido, con lo devuelto ya restado', () => {
    const [f] = filasDeVendedores([vendedor({ ventas: 1, cobrado: 1000, devuelto: 200, con_costo: 400, costo: 300, dias: 1 })])
    expect(f.cobertura).toBe(50)
  })

  it('sin ventas no divide por cero', () => {
    const [f] = filasDeVendedores([vendedor({ anuladas: 2 })])
    expect(f.ticket).toBeNull()
    expect(f.por_dia).toBeNull()
    expect(f.parte).toBeNull()
    expect(f.margen).toBeNull()
  })

  it('las personas primero; las cuentas compartidas y las ventas sin vendedor, al final', () => {
    const filas = filasDeVendedores([
      vendedor({ id: null, nombre: null, cobrado: 9000, ventas: 1 }),
      vendedor({ id: 'm', nombre: 'Mostrador 1 y 2', compartida: true, cobrado: 8000, ventas: 1 }),
      vendedor({ id: 'a', nombre: 'Ana', cobrado: 100, ventas: 1 }),
      vendedor({ id: 'b', nombre: 'Beto', cobrado: 500, ventas: 1 }),
    ])
    expect(filas.map((f) => f.nombre)).toEqual(['Beto', 'Ana', 'Sin vendedor', 'Mostrador 1 y 2'])
    expect(filas.map((f) => f.persona)).toEqual([true, true, false, false])
    expect(filas[2].clave).toBe('sin-vendedor')
  })

  it('quien más vendió es una persona, nunca una cuenta compartida', () => {
    const t = totalesDelEquipo(
      filasDeVendedores([
        vendedor({ id: 'm', nombre: 'Mostrador', compartida: true, cobrado: 8000, ventas: 2 }),
        vendedor({ id: 'a', nombre: 'Ana', cobrado: 2000, ventas: 2 }),
      ]),
    )
    expect(t.primero?.nombre).toBe('Ana')
    expect(t.vendido).toBe(10000)
    expect(t.ticket).toBe(2500)
    expect(totalesDelEquipo([]).primero).toBeNull()
  })

  it('avisa cuando el período toca días de antes del PIN', () => {
    expect(tocaAntesDelPin('2026-12-01')).toBe(true)
    expect(tocaAntesDelPin('2026-12-05')).toBe(false)
  })

  it('el Excel lleva una fila por vendedor con su rol', () => {
    const l = vendedoresAListado(
      filasDeVendedores([vendedor({ ventas: 1, cobrado: 10, dias: 1 }), vendedor({ id: null, nombre: null, ventas: 1, cobrado: 5, dias: 1 })]),
      '2026-12-01', '2026-12-21',
    )
    expect(l.filas).toHaveLength(2)
    expect(l.filas[0][0]).toBe('Ana')
    expect(l.filas[1][1]).toBe('Cuenta compartida o sin vendedor')
    expect(l.antes?.[0]).toContain('del 01/12/2026 al 21/12/2026')
  })
})

describe('la ficha', () => {
  it('semana a semana, con el promedio de las personas que vendieron esa semana', () => {
    const s = semanasDe(
      'a',
      [
        { vendedor_id: 'a', semana: '2026-12-07', vendido: 300 },
        { vendedor_id: 'b', semana: '2026-12-07', vendido: 100 },
        { vendedor_id: null, semana: '2026-12-07', vendido: 9999 },
        { vendedor_id: 'b', semana: '2026-12-14', vendido: 200 },
      ],
      new Set(['a', 'b']),
    )
    expect(s).toEqual([
      { semana: '2026-12-07', vendido: 300, promedio: 200 },
      { semana: '2026-12-14', vendido: 0, promedio: 200 },
    ])
  })

  it('el cuadro de horas va de la primera a la última hora del equipo y salta los días vacíos', () => {
    const m = mapaDeHoras('a', [
      { vendedor_id: 'a', dia: 1, hora: 9, ventas: 3 },
      { vendedor_id: 'a', dia: 1, hora: 10, ventas: 1 },
      { vendedor_id: 'b', dia: 6, hora: 12, ventas: 7 },
    ])
    expect(m.horas).toEqual([9, 10, 11, 12])
    expect(m.ventas[0]).toEqual([3, 1, 0, 0])
    expect(m.ventas[5]).toEqual([0, 0, 0, 0])
    expect(m.maximo).toBe(3)
    expect(m.dias).toEqual([1, 6])
    expect(mapaDeHoras('a', []).horas).toEqual([])
  })

  it('las categorías, de la que más vendió a la que menos, con su parte', () => {
    const c = categoriasDe('a', [
      { vendedor_id: 'a', categoria: 'Farmacia', importe: 100 },
      { vendedor_id: 'a', categoria: null, importe: 300 },
      { vendedor_id: 'a', categoria: 'Agro', importe: -50 },
      { vendedor_id: 'b', categoria: 'Farmacia', importe: 999 },
    ])
    expect(c).toEqual([
      { categoria: 'Sin categoría', importe: 300, parte: 75 },
      { categoria: 'Farmacia', importe: 100, parte: 25 },
    ])
  })
})
