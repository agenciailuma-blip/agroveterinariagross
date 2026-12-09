import { describe, expect, it } from 'vitest'
import { paraAvisar, porPreparar, sumarVistos, type PedidoParaAvisar } from '@/lib/avisoPedidosWeb'

const AHORA = new Date('2026-12-09T15:00:00Z').getTime()
const pedido = (id: string, horas: number, estado = 'recibido'): PedidoParaAvisar => ({
  id,
  numero: `GR-${id}`,
  estado,
  recibido_en: new Date(AHORA - horas * 3600_000).toISOString(),
  cliente_nombre: 'Ana',
  total: 1000,
  entrega: 'retira',
})

describe('el aviso de pedido web nuevo', () => {
  it('por preparar son sólo los recibidos, el más nuevo primero', () => {
    const r = porPreparar([pedido('a', 5), pedido('b', 1), pedido('c', 2, 'preparado')])
    expect(r.map((p) => p.id)).toEqual(['b', 'a'])
  })

  it('salta lo que no se vio en esta PC, el más viejo primero', () => {
    const r = paraAvisar([pedido('a', 3), pedido('b', 1), pedido('c', 2)], new Set(['c']), AHORA)
    expect(r.map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('lo preparado o de hace más de un día no salta', () => {
    const r = paraAvisar([pedido('a', 25), pedido('b', 1, 'preparado'), pedido('c', 23)], new Set(), AHORA)
    expect(r.map((p) => p.id)).toEqual(['c'])
  })

  it('los vistos no se repiten y se quedan con los últimos 200', () => {
    expect(sumarVistos(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c'])
    const muchos = Array.from({ length: 200 }, (_, i) => `x${i}`)
    const r = sumarVistos(muchos, ['nuevo'])
    expect(r).toHaveLength(200)
    expect(r[0]).toBe('x1')
    expect(r.at(-1)).toBe('nuevo')
  })
})
