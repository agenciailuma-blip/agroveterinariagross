import { describe, expect, it } from 'vitest'
import {
  avisoEnElCobro,
  faltaElComprador,
  preguntaPorElComprador,
} from './compradorIdentificado'

const sin = { numero_documento: null, tipo_documento_id: 99 }
const con = { numero_documento: '31456789', tipo_documento_id: 96 }

describe('desde cuándo hace falta el comprador', () => {
  it('desde $10.000.000 inclusive, a quien no tiene documento', () => {
    expect(faltaElComprador(9_999_999.99, sin)).toBe(false)
    expect(faltaElComprador(10_000_000, sin)).toBe(true)
    expect(faltaElComprador(96_040_000, sin)).toBe(true)
  })

  it('la suma con restos de coma flotante se mira al centavo', () => {
    expect(faltaElComprador(9_999_999.999999998, sin)).toBe(true)
  })

  it('con documento no frena', () => {
    expect(faltaElComprador(50_000_000, con)).toBe(false)
    const cuit = { numero_documento: '20-14636976-7', tipo_documento_id: 80 }
    expect(faltaElComprador(50_000_000, cuit)).toBe(false)
  })

  it('vacío o en cero es no tenerlo', () => {
    expect(faltaElComprador(10_000_000, { ...con, numero_documento: '' })).toBe(true)
    expect(faltaElComprador(10_000_000, { ...con, numero_documento: '0' })).toBe(true)
  })

  it('con número pero «sin identificar» (o sin tipo) tampoco alcanza', () => {
    expect(faltaElComprador(10_000_000, { ...con, tipo_documento_id: 99 })).toBe(true)
    expect(faltaElComprador(10_000_000, { ...con, tipo_documento_id: null })).toBe(true)
  })

  it('sin saber quién es el cliente, no frena', () => {
    expect(faltaElComprador(50_000_000, null)).toBe(false)
    expect(faltaElComprador(50_000_000, undefined)).toBe(false)
  })

  it('en el mostrador, seguir sin factura se acepta sólo con el botón', () => {
    expect(preguntaPorElComprador.soloConBoton).toBe(true)
    expect(preguntaPorElComprador.cancelar).toBe('Elegir el comprador')
  })
})

describe('lo que dice el cobro', () => {
  it('a Consumidor Final no le pide cargar el documento en la ficha', () => {
    const texto = avisoEnElCobro({ codigo: 'CF' }, false)
    expect(texto).toContain('Rehacé la venta')
    expect(texto).not.toContain('ficha')
    expect(texto).not.toContain('Proforma')
  })

  it('a un cliente con ficha le pide tipo y número, y ofrece la proforma si la hay', () => {
    const texto = avisoEnElCobro({ codigo: 'C15' }, true)
    expect(texto).toContain('tipo y el número')
    expect(texto).toContain('O elegí Proforma.')
  })
})
