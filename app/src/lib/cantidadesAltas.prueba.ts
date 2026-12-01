import { describe, expect, it } from 'vitest'
import {
  preguntaPorCambio,
  preguntaPorCantidades,
  renglonesParaRevisar,
} from './cantidadesAltas'

const renglon = (
  cantidad: number,
  precio_unitario: number,
  descripcion = 'Alimento',
  unidad_medida = 'unidad',
) => ({ descripcion, cantidad, precio_unitario, unidad_medida })

describe('qué renglones se preguntan', () => {
  it('el del 30/11: 9.800 kg', () => {
    expect(renglonesParaRevisar([renglon(9800, 9800)])).toHaveLength(1)
  })

  it('desde 500 unidades o kilos, aunque sea barato', () => {
    expect(renglonesParaRevisar([renglon(499.999, 10)])).toHaveLength(0)
    expect(renglonesParaRevisar([renglon(500, 10)])).toHaveLength(1)
  })

  it('en gramos o mililitros, 500 es poco: sólo cuenta el importe', () => {
    expect(renglonesParaRevisar([renglon(750, 10, 'Premio', 'gramo')])).toHaveLength(0)
    expect(renglonesParaRevisar([renglon(750, 10, 'Jarabe', 'ml')])).toHaveLength(0)
    expect(renglonesParaRevisar([renglon(750, 4000, 'Jarabe', 'ml')])).toHaveLength(1)
  })

  it('un renglón de más de $2.000.000, aunque sea uno solo', () => {
    expect(renglonesParaRevisar([renglon(1, 2_000_000)])).toHaveLength(0)
    expect(renglonesParaRevisar([renglon(1, 2_000_000.01)])).toHaveLength(1)
  })

  it('mira cada renglón y no el total de la venta', () => {
    expect(renglonesParaRevisar([renglon(1, 1_500_000), renglon(1, 1_500_000)])).toHaveLength(0)
  })

  it('una venta común no pregunta nada', () => {
    expect(preguntaPorCantidades([renglon(3.125, 4800), renglon(12, 40_900)])).toBeNull()
    expect(preguntaPorCantidades([])).toBeNull()
  })
})

describe('la pregunta', () => {
  it('muestra la cuenta, y sólo se acepta con el botón', () => {
    const p = preguntaPorCantidades([
      renglon(9800, 9800, 'AGILITY CAT x kg', 'kg'),
      renglon(1, 100, 'Otro'),
    ])!
    expect(p.titulo).toBe('¿Está bien este renglón?')
    expect(p.detalle).toContain('AGILITY CAT x kg')
    expect(p.detalle).toContain('9.800 kg ×')
    expect(p.cancelar).toBe('Volver a corregir')
    expect(p.detalle).toContain('96.040.000,00')
    expect(p.detalle).not.toContain('Otro')
    expect(p.soloConBoton).toBe(true)
  })

  it('dice la unidad, con los decimales del renglón', () => {
    expect(preguntaPorCantidades([renglon(612.375, 10, 'Suelto', 'kg')])!.detalle).toContain('612,375 kg')
    expect(preguntaPorCantidades([renglon(1, 3_000_000)])!.detalle).toContain('1 unidad ×')
  })

  it('con muchos renglones muestra tres y cuenta el resto', () => {
    const muchos = Array.from({ length: 5 }, (_, i) => renglon(600, 10, `Producto ${i + 1}`))
    const p = preguntaPorCantidades(muchos)!
    expect(p.titulo).toBe('¿Están bien estos renglones?')
    expect(p.detalle).toContain('Producto 3')
    expect(p.detalle).not.toContain('Producto 4')
    expect(p.detalle).toContain('Y 2 renglones más.')
  })
})

describe('al corregir en la caja', () => {
  const sin = (cantidad: number, precio_unitario: number) => ({
    descripcion: 'Alimento',
    cantidad,
    precio_unitario,
  })

  it('pregunta cuando el «+» lleva el renglón a 500, sin unidad que mostrar', () => {
    const p = preguntaPorCambio(sin(499, 10), sin(500, 10))!
    expect(p.detalle).toContain('500 × ')
    expect(p.cancelar).toBe('No cambiar')
    expect(p.soloConBoton).toBe(true)
  })

  it('no vuelve a preguntar por uno que ya era alto', () => {
    expect(preguntaPorCambio(sin(500, 10), sin(501, 10))).toBeNull()
    expect(preguntaPorCambio(sin(501, 10), sin(500, 10))).toBeNull()
  })

  it('pregunta cuando el cambio pasa el importe', () => {
    expect(preguntaPorCambio(sin(1, 1_500_000), sin(2, 1_500_000))).not.toBeNull()
  })

  it('pregunta al agregar un producto caro, y no uno común', () => {
    expect(preguntaPorCambio(null, sin(1, 2_500_000))).not.toBeNull()
    expect(preguntaPorCambio(null, sin(1, 9800))).toBeNull()
  })
})
