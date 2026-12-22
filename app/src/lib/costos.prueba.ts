import { describe, expect, it } from 'vitest'
import { conSusCostos, sinCostosSinTocar } from '@/lib/api/catalogo'
import { puedeVerCostos } from '@/lib/costos'

const con = (...claves: string[]) => (c: string) => claves.includes(c)

describe('quién ve los costos', () => {
  it('con «Ver reportes» o con «Ver compras»', () => {
    expect(puedeVerCostos(con('reportes.ver'))).toBe(true)
    expect(puedeVerCostos(con('compras.ver', 'stock.ver'))).toBe(true)
  })

  it('un vendedor o un cajero, no', () => {
    expect(puedeVerCostos(con('productos.ver', 'stock.ver', 'ventas.crear', 'compras.solicitar'))).toBe(false)
  })
})

describe('la ficha y sus costos', () => {
  const ficha = { id: 'p1', precio_venta: 100 } as Parameters<typeof conSusCostos>[0]

  it('quien puede verlos los tiene en el formulario, también si están vacíos', () => {
    expect(conSusCostos(ficha, { costo: 60, margen_sobre_costo: 40 }, true)).toMatchObject({ costo: 60, margen_sobre_costo: 40 })
    expect(conSusCostos(ficha, { costo: null, margen_sobre_costo: null }, true)).toHaveProperty('costo', null)
  })

  // Lo que está en el formulario se guarda entero: si el costo estuviera
  // vacío porque no se puede ver, guardar la ficha lo borraría.
  it('sin permiso, o si no llegaron, los campos no están: guardar no los borra', () => {
    const sin = conSusCostos(ficha, { costo: null, margen_sobre_costo: null }, false)
    expect(sin).not.toHaveProperty('costo')
    expect(sin).not.toHaveProperty('margen_sobre_costo')
    expect(conSusCostos(ficha, null, true)).not.toHaveProperty('costo')
  })

  it('al guardar viaja sólo el costo que se cambió', () => {
    const original = { nombre_interno: 'A', costo: null, margen_sobre_costo: 40 }
    // Llegó vacío (porque no se ve o porque no tiene) y nadie lo tocó.
    expect(sinCostosSinTocar({ ...original, nombre_interno: 'B' }, original)).toEqual({ nombre_interno: 'B' })
    expect(sinCostosSinTocar({ ...original, costo: 70 }, original)).toEqual({ nombre_interno: 'A', costo: 70 })
    // Vaciarlo a propósito sí se guarda.
    expect(sinCostosSinTocar({ costo: null }, { costo: 70 })).toEqual({ costo: null })
  })
})
