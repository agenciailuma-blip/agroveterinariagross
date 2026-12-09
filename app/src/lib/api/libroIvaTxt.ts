import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'

/*
  ─────────────────────────────────────────────────────────────
  Ventas y compras en TXT, para el sistema del contador

  El 09/12 mandó un archivo de compras de ejemplo: es el diseño de ARCA
  para el Libro de IVA Digital (el mismo del viejo régimen de compras y
  ventas, RG 3685). Renglones de ancho fijo, sin separadores, en
  Windows-1252 y con fin de línea de Windows. Son dos archivos por lado:
  los comprobantes y sus alícuotas.

  Un carácter de más o de menos y el programa del contador no lo lee:
  los anchos de abajo no se tocan sin su diseño a la vista.

    ventas     comprobantes 266 · alícuotas 62
    compras    comprobantes 325 · alícuotas 84

  Los importes van siempre en positivo, sin coma y con dos decimales
  fijos. Que una nota de crédito reste lo dice su código de comprobante.
  ─────────────────────────────────────────────────────────────
*/

type Numero = number | string

interface Alicuota {
  alicuota_iva_id: number
  base_imponible: Numero
  importe: Numero
}

interface ComprobanteComun {
  fecha: string
  numero: number
  neto_no_gravado: Numero
  exento: Numero
  total: Numero
}

export interface VentaParaTxt extends ComprobanteComun {
  tipo_comprobante_id: number
  punto: { numero: number } | { numero: number }[] | null
  moneda: string | null
  cotizacion: Numero | null
  receptor_nombre: string
  receptor_tipo_documento_id: number | null
  receptor_documento: string | null
  comprobante_alicuota: Alicuota[] | null
  comprobante_tributo: { importe: Numero }[] | null
}

export interface CompraParaTxt extends ComprobanteComun {
  tipo_comprobante_id: number
  punto_venta: number
  iva_total: Numero
  tipo: { clase: string | null } | { clase: string | null }[] | null
  proveedor: Proveedor | Proveedor[] | null
  compra_alicuota: Alicuota[] | null
  compra_tributo: { descripcion: string; importe: Numero }[] | null
}

interface Proveedor {
  nombre: string
  tipo_documento_id: number | null
  numero_documento: string | null
}

export interface ArchivosTxt {
  comprobantes: string[]
  alicuotas: string[]
}

const uno = <T,>(v: T | T[] | null | undefined): T | null =>
  Array.isArray(v) ? (v[0] ?? null) : (v ?? null)

/** Número entero, con ceros adelante. */
const entero = (v: Numero, ancho: number) => String(v).padStart(ancho, '0')

/** 1234.5 → «000000000123450». */
const importe = (v: number, ancho = 15) => entero(Math.round(Math.abs(v) * 100), ancho)

/*
  Texto, cortado o completado con espacios. Se junta cada tilde con su
  letra ANTES de medir, y un emoji pasa a ser un solo «?»: si no, el
  renglón sale con un carácter de menos y se corre todo.
*/
const texto = (v: string, ancho: number) =>
  v
    .normalize('NFC')
    .replace(/[\u{10000}-\u{10FFFF}]/gu, '?')
    .replace(/[\r\n\t]/g, ' ')
    .slice(0, ancho)
    .padEnd(ancho, ' ')

const suma = (filas: { importe: Numero }[]) => filas.reduce((s, f) => s + Number(f.importe), 0)

function documento(tipo: number | null, numero: string | null) {
  const digitos = (numero ?? '').replace(/\D/g, '')
  // Sin documento va como «sin identificar», que en ARCA es 99 y cero.
  return !digitos || tipo === 99
    ? { codigo: '99', numero: entero(0, 20) }
    : { codigo: entero(tipo ?? 80, 2), numero: entero(digitos, 20) }
}

/*
  Las alícuotas de un comprobante. Uno sin nada gravado (todo exento o no
  gravado) igual declara una, en 0 % y en cero, y dice por qué en el
  «código de operación».
*/
function alicuotasDe(lineas: Alicuota[] | null, c: ComprobanteComun) {
  if (lineas?.length) {
    return {
      lineas: [...lineas].sort((a, b) => a.alicuota_iva_id - b.alicuota_iva_id),
      operacion: '0',
    }
  }
  const operacion = Number(c.exento) > 0 ? 'E' : Number(c.neto_no_gravado) > 0 ? 'N' : '0'
  return { lineas: [{ alicuota_iva_id: 3, base_imponible: 0, importe: 0 }], operacion }
}

const cola = (a: Alicuota) =>
  importe(Number(a.base_imponible)) + entero(a.alicuota_iva_id, 4) + importe(Number(a.importe))

export function ventasATxt(ventas: VentaParaTxt[]): ArchivosTxt {
  const salida: ArchivosTxt = { comprobantes: [], alicuotas: [] }

  for (const v of ventas) {
    const tipo = entero(v.tipo_comprobante_id, 3)
    const punto = entero(uno(v.punto)?.numero ?? 0, 5)
    const numero = entero(v.numero, 20)
    const doc = documento(v.receptor_tipo_documento_id, v.receptor_documento)
    const { lineas, operacion } = alicuotasDe(v.comprobante_alicuota, v)

    salida.comprobantes.push(
      v.fecha.slice(0, 10).replaceAll('-', '') +
        tipo +
        punto +
        numero +
        numero + // «hasta»: cada comprobante va solo.
        doc.codigo +
        doc.numero +
        texto(v.receptor_nombre, 30) +
        importe(Number(v.total)) +
        importe(Number(v.neto_no_gravado)) +
        importe(0) + // percepción a no categorizados
        importe(Number(v.exento)) +
        importe(0) + // percepciones nacionales
        importe(suma(v.comprobante_tributo ?? [])) + // lo que Gross percibe es IIBB
        importe(0) + // municipales
        importe(0) + // internos
        (!v.moneda || v.moneda === '$' ? 'PES' : v.moneda) +
        entero(Math.round(Number(v.cotizacion ?? 1) * 1_000_000), 10) +
        String(lineas.length) +
        operacion +
        importe(0) + // otros tributos
        '00000000', // vencimiento del pago: sólo en servicios
    )
    for (const a of lineas) salida.alicuotas.push(tipo + punto + numero + cola(a))
  }
  return salida
}

export function comprasATxt(compras: CompraParaTxt[]): ArchivosTxt {
  const salida: ArchivosTxt = { comprobantes: [], alicuotas: [] }

  for (const c of compras) {
    const tipo = entero(c.tipo_comprobante_id, 3)
    const punto = entero(c.punto_venta, 5)
    const numero = entero(c.numero, 20)
    const proveedor = uno(c.proveedor)
    const doc = documento(proveedor?.tipo_documento_id ?? null, proveedor?.numero_documento ?? null)

    // Una factura B o C no discrimina IVA: ARCA la pide sin alícuotas.
    const sinDiscriminar = ['B', 'C'].includes(uno(c.tipo)?.clase ?? '')
    const { lineas, operacion } = sinDiscriminar
      ? { lineas: [], operacion: '0' }
      : alicuotasDe(c.compra_alicuota, c)

    // Cada concepto cargado en Compras, a su columna.
    const columna = { iva: 0, nacionales: 0, iibb: 0, internos: 0, otros: 0 }
    for (const t of c.compra_tributo ?? []) {
      const donde =
        t.descripcion === 'Percepción de IVA'
          ? 'iva'
          : t.descripcion === 'Percepción de IIBB'
            ? 'iibb'
            : t.descripcion === 'Retención de Ganancias' || t.descripcion === 'Retención SUSS'
              ? 'nacionales'
              : t.descripcion === 'Impuestos internos'
                ? 'internos'
                : 'otros'
      columna[donde] += Number(t.importe)
    }

    salida.comprobantes.push(
      c.fecha.slice(0, 10).replaceAll('-', '') +
        tipo +
        punto +
        numero +
        texto('', 16) + // despacho de importación
        doc.codigo +
        doc.numero +
        texto(proveedor?.nombre ?? '', 30) +
        importe(Number(c.total)) +
        importe(sinDiscriminar ? 0 : Number(c.neto_no_gravado)) +
        importe(sinDiscriminar ? 0 : Number(c.exento)) +
        importe(columna.iva) +
        importe(columna.nacionales) +
        importe(columna.iibb) +
        importe(0) + // municipales
        importe(columna.internos) +
        'PES' +
        '0001000000' +
        String(lineas.length) +
        operacion +
        importe(sinDiscriminar ? 0 : Number(c.iva_total)) + // crédito fiscal computable
        importe(columna.otros) +
        entero(0, 11) + // CUIT del corredor
        texto('', 30) +
        importe(0), // IVA comisión
    )
    for (const a of lineas) {
      salida.alicuotas.push(tipo + punto + numero + doc.codigo + doc.numero + cola(a))
    }
  }
  return salida
}

export async function ventasParaTxt(desde: string, hasta: string): Promise<ArchivosTxt> {
  const filas = await todasLasFilas<VentaParaTxt>((primera, ultima) =>
    supabase
      .from('comprobante')
      .select(
        `fecha, numero, tipo_comprobante_id, neto_no_gravado, exento, total, moneda, cotizacion,
         receptor_nombre, receptor_tipo_documento_id, receptor_documento,
         punto:punto_venta_id(numero),
         comprobante_alicuota(alicuota_iva_id, base_imponible, importe),
         comprobante_tributo(importe)`,
      )
      .gte('fecha', desde)
      .lte('fecha', hasta)
      // Los mismos estados que el Excel: sólo lo que existe para ARCA.
      .in('estado', ['autorizado', 'contingencia', 'informado'])
      .order('fecha')
      .order('numero')
      .order('id')
      .range(primera, ultima),
  )
  return ventasATxt(filas)
}

export async function comprasParaTxt(desde: string, hasta: string): Promise<ArchivosTxt> {
  const filas = await todasLasFilas<CompraParaTxt>((primera, ultima) =>
    supabase
      .from('compra')
      .select(
        `fecha, punto_venta, numero, tipo_comprobante_id, neto_no_gravado, exento, iva_total, total,
         tipo:tipo_comprobante_id(clase),
         proveedor:proveedor_id(nombre, tipo_documento_id, numero_documento),
         compra_alicuota(alicuota_iva_id, base_imponible, importe),
         compra_tributo(descripcion, importe)`,
      )
      .is('eliminado_en', null)
      .gte('fecha', desde)
      .lte('fecha', hasta)
      .order('fecha')
      .order('numero')
      .order('id')
      .range(primera, ultima),
  )
  return comprasATxt(filas)
}

/*
  El archivo, en Windows-1252: un byte por letra. En UTF-8 la «Ñ» ocupa
  dos y corre todo lo que sigue en el renglón.
*/
export function aWindows1252(renglones: string[]): Uint8Array<ArrayBuffer> {
  const todo = renglones.map((r) => `${r}\r\n`).join('')
  return Uint8Array.from(todo, (letra) => {
    const codigo = letra.charCodeAt(0)
    if (codigo <= 0xff) return codigo
    if ('‘’'.includes(letra)) return 0x27
    if ('“”'.includes(letra)) return 0x22
    if ('–—'.includes(letra)) return 0x2d
    return 0x3f // «?»
  })
}
