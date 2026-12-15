import { afterEach, describe, expect, it, vi } from 'vitest'
import { borrarLoGuardadoDelMostrador, motivoDelError, GUARDADO_DEL_MOSTRADOR } from '@/components/ErrorDePantalla'

describe('el cartel de error de pantalla', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('resume el motivo en una línea corta', () => {
    expect(motivoDelError(new TypeError('Cannot read\n  properties of undefined'))).toBe(
      'TypeError: Cannot read properties of undefined',
    )
    expect(motivoDelError('algo')).toBe('algo')
    expect(motivoDelError(new Error('x'.repeat(500))).length).toBe(300)
    expect(motivoDelError('')).toBe('Sin detalle')
  })

  it('«Empezar de cero» borra sólo lo guardado del Mostrador', () => {
    const guardado = new Map<string, string>([
      ['gross.venta-en-curso', '[]'],
      ['gross.mostrador.cobrando', '{}'],
      ['gross.terminal', 'Mostrador 1'],
      ['gross.avisa_pedidos_web', 'si'],
    ])
    vi.stubGlobal('localStorage', { removeItem: (k: string) => guardado.delete(k) })
    borrarLoGuardadoDelMostrador()
    expect([...guardado.keys()]).toEqual(['gross.terminal', 'gross.avisa_pedidos_web'])
    expect(GUARDADO_DEL_MOSTRADOR).toEqual(['gross.venta-en-curso', 'gross.mostrador.cobrando'])
  })

  it('sin acceso al guardado no se rompe', () => {
    vi.stubGlobal('localStorage', {
      removeItem: () => {
        throw new Error('bloqueado')
      },
    })
    expect(() => borrarLoGuardadoDelMostrador()).not.toThrow()
  })
})
