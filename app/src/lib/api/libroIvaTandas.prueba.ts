import { beforeEach, describe, expect, it, vi } from 'vitest'
import { comprasParaElContador, percepcionesParaRentas, ventasParaElContador } from './libroIva'

/*
  Las tres descargas del contador contra un servidor que, como el real,
  nunca entrega más de mil filas por pedido.
*/
const servidor = vi.hoisted(() => ({
  filas: [] as unknown[],
  tandas: [] as [number, number][],
  orden: [] as string[],
  error: null as { message: string } | null,
}))

vi.mock('@/lib/supabase', () => {
  const consulta = () => {
    let rango: [number, number] = [0, 999]
    const q = {
      select: () => q,
      gte: () => q,
      lte: () => q,
      in: () => q,
      is: () => q,
      order: (columna: string) => {
        servidor.orden.push(columna)
        return q
      },
      range: (desde: number, hasta: number) => {
        rango = [desde, hasta]
        servidor.tandas.push(rango)
        return q
      },
      then: (listo: (r: unknown) => unknown) =>
        Promise.resolve({
          data: servidor.error
            ? null
            : servidor.filas.slice(rango[0], Math.min(rango[1] + 1, rango[0] + 1000)),
          error: servidor.error,
        }).then(listo),
    }
    return q
  }
  return { supabase: { from: consulta } }
})

const comprobante = (numero: number) => ({
  fecha: '2026-12-01',
  numero,
  neto_gravado: 100,
  neto_no_gravado: 0,
  exento: 0,
  iva_total: 21,
  tributos_total: 0,
  total: 121,
  cae: '1',
  moneda: 'PES',
  cotizacion: 1,
  receptor_nombre: 'X',
  receptor_tipo_documento_id: 99,
  receptor_documento: null,
  tipo: { id: 6, descripcion: 'Factura B', signo: 1 },
  punto: { numero: 6 },
})

beforeEach(() => {
  servidor.filas = []
  servidor.tandas = []
  servidor.orden = []
  servidor.error = null
})

describe('las descargas del contador traen el mes entero', () => {
  it('ventas: más de mil comprobantes, sin repetir ni perder ninguno', async () => {
    servidor.filas = Array.from({ length: 2345 }, (_, i) => comprobante(i + 1))
    const filas = await ventasParaElContador('2026-12-01', '2026-12-31')
    expect(filas.map((f) => f.numero)).toEqual(servidor.filas.map((_, i) => i + 1))
    expect(servidor.tandas).toEqual([[0, 999], [1000, 1999], [2000, 2999]])
    // El desempate: sin él, el salto entre tandas no es fijo.
    expect(servidor.orden.slice(0, 3)).toEqual(['fecha', 'numero', 'id'])
  })

  it('ventas: justo mil pide una tanda más y termina', async () => {
    servidor.filas = Array.from({ length: 1000 }, (_, i) => comprobante(i + 1))
    expect(await ventasParaElContador('2026-12-01', '2026-12-31')).toHaveLength(1000)
    expect(servidor.tandas).toHaveLength(2)
  })

  it('percepciones: más de mil', async () => {
    servidor.filas = Array.from({ length: 1500 }, (_, i) => ({
      descripcion: 'Percepción',
      base_imponible: 100,
      alicuota: 3,
      importe: 3,
      comprobante: comprobante(i + 1),
    }))
    expect(await percepcionesParaRentas('2026-12-01', '2026-12-31')).toHaveLength(1500)
    expect(servidor.orden).toContain('id')
  })

  it('compras: más de mil', async () => {
    servidor.filas = Array.from({ length: 1001 }, (_, i) => ({
      fecha: '2026-12-01',
      punto_venta: 1,
      numero: i + 1,
      neto_gravado: 100,
      neto_no_gravado: 0,
      exento: 0,
      iva_total: 21,
      total: 121,
      proveedor: null,
      tipo: null,
      compra_tributo: [],
    }))
    expect(await comprasParaElContador('2026-12-01', '2026-12-31')).toHaveLength(1001)
  })

  it('si una tanda falla, avisa: no entrega un archivo a medias', async () => {
    servidor.error = { message: 'se cortó' }
    await expect(ventasParaElContador('2026-12-01', '2026-12-31')).rejects.toThrow('se cortó')
  })
})
