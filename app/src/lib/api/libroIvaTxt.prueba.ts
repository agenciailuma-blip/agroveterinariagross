import { describe, expect, it } from 'vitest'
import { aWindows1252, comprasATxt, ventasATxt, type CompraParaTxt, type VentaParaTxt } from '@/lib/api/libroIvaTxt'

/*
  El diseño de ARCA es de ancho fijo: se prueba el renglón entero, y los
  valores son inventados.
*/

const cero = '0'.repeat(15)

const compra: CompraParaTxt = {
  fecha: '2026-11-06',
  tipo_comprobante_id: 1,
  punto_venta: 2,
  numero: 345,
  proveedor: { nombre: 'PROVEEDOR ÑANDÚ', tipo_documento_id: 80, numero_documento: '30-71234567-8' },
  total: 1240,
  neto_no_gravado: 0,
  exento: 0,
  iva_total: 210,
  tipo: { clase: 'A' },
  compra_alicuota: [{ alicuota_iva_id: 5, base_imponible: 1000, importe: 210 }],
  compra_tributo: [{ descripcion: 'Percepción de IIBB', importe: '30.0000' }],
}

const venta: VentaParaTxt = {
  fecha: '2026-11-07',
  tipo_comprobante_id: 8,
  punto: { numero: 9 },
  numero: 12,
  moneda: 'PES',
  cotizacion: 1,
  receptor_nombre: 'Consumidor final',
  receptor_tipo_documento_id: 99,
  receptor_documento: null,
  total: 121,
  neto_no_gravado: 0,
  exento: 0,
  comprobante_alicuota: [{ alicuota_iva_id: 5, base_imponible: 100, importe: 21 }],
  comprobante_tributo: [],
}

describe('compras en TXT', () => {
  it('arma el renglón de 325 y su alícuota de 84', () => {
    const t = comprasATxt([compra])
    const quien = '80' + '00000000030712345678'
    const numero = '001' + '00002' + '00000000000000000345'
    expect(t.comprobantes).toEqual([
      '20261106' + numero + ' '.repeat(16) + quien + 'PROVEEDOR ÑANDÚ'.padEnd(30) +
        '000000000124000' + cero.repeat(4) + '000000000003000' + cero.repeat(2) +
        'PES' + '0001000000' + '1' + '0' + '000000000021000' + cero + '0'.repeat(11) + ' '.repeat(30) + cero,
    ])
    expect(t.comprobantes[0]).toHaveLength(325)
    expect(t.alicuotas).toEqual([numero + quien + '000000000100000' + '0005' + '000000000021000'])
    expect(t.alicuotas[0]).toHaveLength(84)
  })

  it('una factura C va sin alícuotas', () => {
    const t = comprasATxt([{ ...compra, tipo_comprobante_id: 11, tipo: { clase: 'C' } }])
    expect(t.alicuotas).toEqual([])
    expect(t.comprobantes[0].slice(237, 239)).toBe('00')
  })

  it('todo exento declara una alícuota en cero y lo dice', () => {
    const t = comprasATxt([{ ...compra, exento: 1240, iva_total: 0, compra_alicuota: [] }])
    expect(t.comprobantes[0].slice(237, 239)).toBe('1E')
    expect(t.alicuotas[0].slice(-34)).toBe(cero + '0003' + cero)
  })
})

describe('ventas en TXT', () => {
  it('arma el renglón de 266 y su alícuota de 62', () => {
    const t = ventasATxt([venta])
    const numero = '00000000000000000012'
    expect(t.comprobantes).toEqual([
      '20261107' + '008' + '00009' + numero + numero + '99' + '0'.repeat(20) +
        'Consumidor final'.padEnd(30) + '000000000012100' + cero.repeat(7) +
        'PES' + '0001000000' + '1' + '0' + cero + '00000000',
    ])
    expect(t.comprobantes[0]).toHaveLength(266)
    expect(t.alicuotas).toEqual(['008' + '00009' + numero + '000000000010000' + '0005' + '000000000002100'])
    expect(t.alicuotas[0]).toHaveLength(62)
  })
})

describe('columnas que no se pueden cruzar', () => {
  it('cada percepción de una compra va a la suya', () => {
    const conceptos = [
      'Percepción de IVA',
      'Retención de Ganancias',
      'Retención SUSS',
      'Percepción de IIBB',
      'Impuestos internos',
      'Otro',
    ]
    const [r] = comprasATxt([
      { ...compra, compra_tributo: conceptos.map((descripcion, i) => ({ descripcion, importe: i + 1 })) },
    ]).comprobantes
    const en = (desde: number) => Number(r.slice(desde, desde + 15)) / 100
    // IVA, nacionales (Ganancias + SUSS), IIBB, municipales, internos y otros.
    expect([en(149), en(164), en(179), en(194), en(209), en(254)]).toEqual([1, 5, 4, 0, 5, 6])
  })

  it('lo que Gross percibe en una venta es IIBB', () => {
    const [r] = ventasATxt([{ ...venta, comprobante_tributo: [{ importe: 3.31 }] }]).comprobantes
    expect(r.slice(183, 198)).toBe('000000000000331')
    expect(r.slice(168, 183)).toBe(cero)
  })

  it('un nombre con tildes sueltas o un emoji no corre el renglón', () => {
    const [r] = ventasATxt([{ ...venta, receptor_nombre: 'Nũez \u{1F404}' }]).comprobantes
    expect(aWindows1252([r])).toHaveLength(268)
  })
})

describe('el archivo', () => {
  it('un byte por letra y fin de línea de Windows', () => {
    expect([...aWindows1252(['Ñ’€'])]).toEqual([0xd1, 0x27, 0x3f, 13, 10])
  })
})
