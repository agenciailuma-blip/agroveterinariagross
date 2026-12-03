import { supabase } from '@/lib/supabase'
import type { PedidoDePagina } from '@/lib/api/catalogo'
import { ordenarEnLaBase, pedirPagina } from '@/lib/api/ordenEnLaBase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import type { Listado } from '@/lib/importacion/exportar'
import { aplicarFiltros } from '@/lib/api/filtrosConsulta'
import type { Filtros } from '@/lib/filtros'
import { leerPapel, mismaSerie } from '@/lib/api/buscarComprobantes'
import { agruparPorConcepto } from '@/lib/conceptos'
import { datosEmisor } from '@/lib/api/comprobante'
import { encolar } from '@/lib/local/sync'
import { reservarNumeroNoFiscal } from '@/lib/local/consultas'
import {
  emitirNoFiscalLocal,
  emitirRemitoDirectoLocal,
  obtenerNoFiscalLocal,
  ventaEstaEnEstaComputadora,
} from '@/lib/local/noFiscal'

/*
  Presupuestos, remitos y comprobantes internos.

  Viven en una tabla aparte de los comprobantes fiscales, a propósito: sus
  números son de Gross y no de ARCA, y un documento no fiscal que se
  cuele en una consulta de facturación termina informándole a ARCA algo
  que para el fisco no existe. La separación es lo que hace imposible ese
  error, y por eso también son dos módulos y no uno.
*/

export type TipoNoFiscal = 'presupuesto' | 'remito' | 'comprobante_interno' | 'comprobante_entrega'

export const ETIQUETA_NO_FISCAL: Record<TipoNoFiscal, string> = {
  presupuesto: 'Presupuesto',
  remito: 'Remito logístico',
  // Se llamó «comprobante interno» hasta el 13/11: misma clave y mismo contador.
  comprobante_interno: 'Proforma',
  comprobante_entrega: 'Comprobante de entrega',
}

export const SIGLA_NO_FISCAL: Record<TipoNoFiscal, string> = {
  presupuesto: 'PRE',
  remito: 'REM',
  comprobante_interno: 'PRO',
  comprobante_entrega: 'ENT',
}

export interface DatosEntrega {
  domicilio?: string | null
  localidad?: string | null
  contacto?: string | null
  transportista?: string | null
}

/** El número como se imprime: REM 0002-00000045 */
/** La leyenda de la proforma a convenir. La misma frase la saca la base al definir el precio. */
export const LEYENDA_A_CONVENIR = 'Los precios están sujetos a modificación.'

/*
  La proforma a convenir se imprime sin precios (Lucas, 23/11), como el
  comprobante de entrega. Se reconoce por la leyenda: la base la saca al
  definir el precio, y desde ahí se reimprime con precios. Sirve también
  sin conexión, porque la leyenda viaja en la copia local.
*/
export function esProformaAConvenir(c: { tipo_clave: string; observaciones: string | null }): boolean {
  return c.tipo_clave === 'comprobante_interno' && !!c.observaciones?.includes(LEYENDA_A_CONVENIR)
}

export function numeroNoFiscal(tipo: TipoNoFiscal, serie: string, numero: number): string {
  return `${SIGLA_NO_FISCAL[tipo]} ${serie}-${String(numero).padStart(8, '0')}`
}

/*
  Emitir, con o sin conexión.

  El número lo pone SIEMPRE la terminal, tenga internet o no. Podría
  pedírselo al servidor cuando hay conexión, pero entonces el camino sin
  conexión se usaría sólo el día que se corta internet — que es
  justamente el peor día para estrenarlo. Así se ejerce todos los días.

  No pueden chocar entre terminales porque la serie es el prefijo de
  cada una, y el contador local se alinea con el servidor al
  sincronizar.
*/
export async function emitirNoFiscal(
  ventaId: string,
  tipo: TipoNoFiscal,
  terminalId: string | null,
  opciones: {
    observaciones?: string | null
    validoHasta?: string | null
    entrega?: DatosEntrega
    /** El prefijo de la terminal. Sin él no se puede numerar. */
    serie?: string | null
    /*
      Sólo el remito. En false documenta un compromiso y no toca el
      inventario. Nunca fuerza el descuento: con true sigue rigiendo la
      regla de siempre —descuenta sólo si la venta no lo hizo ya—.
    */
    descuentaStock?: boolean
  } = {},
): Promise<{ id: string; serie: string; numero: number }> {
  const serie = (opciones.serie ?? '').trim() || 'T'
  const id = crypto.randomUUID()
  const numero = await reservarNumeroNoFiscal(tipo, serie)

  const datos = {
    p_venta_id: ventaId,
    p_tipo_clave: tipo,
    p_terminal_id: terminalId,
    p_lineas: null,
    p_observaciones: opciones.observaciones ?? null,
    p_valido_hasta: opciones.validoHasta ?? null,
    p_entrega_domicilio: opciones.entrega?.domicilio ?? null,
    p_entrega_localidad: opciones.entrega?.localidad ?? null,
    p_entrega_contacto: opciones.entrega?.contacto ?? null,
    p_transportista: opciones.entrega?.transportista ?? null,
    p_id: id,
    p_serie: serie,
    p_numero: numero,
    p_ocurrido_en: new Date().toISOString(),
    p_descuenta_stock: opciones.descuentaStock ?? true,
  }

  /*
    La venta que se armó en otra PC y se cobra en esta no siempre está en
    la copia local (pasó el 19/11 con el comprobante de entrega en la
    caja 2). Con conexión no hace falta: sale directo en el servidor,
    como el remito de un pedido web.
  */
  if (navigator.onLine && !(await ventaEstaEnEstaComputadora(ventaId))) {
    const { error } = await supabase.rpc('emitir_comprobante_no_fiscal', datos)
    if (error) throw new Error(error.message)
    return { id, serie, numero }
  }

  // Se guarda acá primero, siempre: es lo que permite imprimir el papel
  // en el acto, y sin conexión es lo único que hay.
  await emitirNoFiscalLocal({
    id,
    ventaId,
    tipo,
    serie,
    numero,
    observaciones: opciones.observaciones,
    validoHasta: opciones.validoHasta,
    entregaDomicilio: opciones.entrega?.domicilio,
    entregaLocalidad: opciones.entrega?.localidad,
    entregaContacto: opciones.entrega?.contacto,
    transportista: opciones.entrega?.transportista,
    descuentaStock: opciones.descuentaStock ?? true,
  })

  if (navigator.onLine) {
    const { error } = await supabase.rpc('emitir_comprobante_no_fiscal', datos)
    if (!error) return { id, serie, numero }
    /*
      Con conexión, un error del servidor puede ser una regla que no se
      cumple —la venta está anulada, falta permiso— o una caída. No hay
      forma barata de distinguirlas acá, así que se encola igual: si era
      una caída, sube sola; si era una regla, queda a la vista en la
      bandeja con su mensaje en vez de perderse.
    */
  }

  await encolar(ventaId, [
    {
      tipo: 'rpc',
      tabla: 'emitir_comprobante_no_fiscal',
      datos,
      descripcion: `${SIGLA_NO_FISCAL[tipo]} ${serie}-${String(numero).padStart(8, '0')}`,
    },
  ])

  return { id, serie, numero }
}

/*
  El remito de un pedido de la tienda online.

  No pasa por la copia local como el de arriba, y no es un descuido: la
  venta de un pedido web nace en el servidor y no baja a las terminales,
  así que guardarla acá primero falla con «la venta no está en esta
  computadora». Pasó al verificar la pantalla de Pedidos. Esa pantalla
  necesita internet de todos modos —el pedido llegó por internet—, así
  que el remito se emite directo en el servidor.

  El número sale igual del contador de la terminal, para que no choque
  con los remitos que esta misma máquina emite sin conexión.
*/
export function emitirRemitoDePedido(
  ventaId: string,
  terminalId: string | null,
  opciones: { serie?: string | null; observaciones?: string | null; entrega: DatosEntrega },
): Promise<{ id: string; serie: string; numero: number }> {
  return emitirEnServidor(ventaId, 'remito', terminalId, opciones)
}

/*
  Lo mismo, para cualquier venta que nació en el servidor: los pedidos
  mayoristas también se facturan allá, y su remito o su comprobante
  interno salen por acá por la misma razón.
*/
export async function emitirEnServidor(
  ventaId: string,
  tipo: 'remito' | 'comprobante_interno' | 'comprobante_entrega',
  terminalId: string | null,
  opciones: { serie?: string | null; observaciones?: string | null; entrega?: DatosEntrega },
): Promise<{ id: string; serie: string; numero: number }> {
  if (!navigator.onLine) throw new Error(`Hace falta conexión para emitir este ${ETIQUETA_NO_FISCAL[tipo].toLowerCase()}.`)

  const serie = (opciones.serie ?? '').trim() || 'T'
  const id = crypto.randomUUID()
  const numero = await reservarNumeroNoFiscal(tipo, serie)
  const entrega = tipo === 'remito' ? opciones.entrega : undefined

  const { error } = await supabase.rpc('emitir_comprobante_no_fiscal', {
    p_venta_id: ventaId,
    p_tipo_clave: tipo,
    p_terminal_id: terminalId,
    p_lineas: null,
    p_observaciones: opciones.observaciones ?? null,
    p_valido_hasta: null,
    p_entrega_domicilio: entrega?.domicilio ?? null,
    p_entrega_localidad: entrega?.localidad ?? null,
    p_entrega_contacto: entrega?.contacto ?? null,
    p_transportista: entrega?.transportista ?? null,
    p_id: id,
    p_serie: serie,
    p_numero: numero,
    p_ocurrido_en: new Date().toISOString(),
    // Nunca fuerza el descuento: el pedido pagado ya descontó al entrar,
    // y la base no descuenta dos veces.
    p_descuenta_stock: true,
  })
  if (error) throw new Error(error.message)
  return { id, serie, numero }
}

/*
  ─────────────────────────────────────────────────────────────
  El remito que nace solo

  Pedido de Lucas el 07/09. Gross emite remitos para la
  municipalidad —y para clientes por pedido— de mercadería que
  todavía no entró al local: se pide especialmente para ese cliente
  y se documenta antes de tenerla.

  Ese remito no puede salir de una venta, porque no hay venta; y no
  puede descontar stock, porque descontaría algo que no está. Por eso
  van juntas las dos cosas: `descuentaStock` en false es lo que lo
  vuelve un documento de compromiso en vez de una salida.

  Las líneas pueden ser de dos clases y se distinguen por una sola
  cosa: si traen `producto_id` o no.

  · Con producto, el nombre y el código salen del catálogo, así el
    papel dice lo mismo que el sistema.
  · Sin producto es una LÍNEA LIBRE —el "producto comodín"—: se
    escribe para la ocasión, no se crea nada en el catálogo, y no
    mueve stock porque no tiene existencias que mover.
  ─────────────────────────────────────────────────────────────
*/
export interface LineaRemito {
  /** Nulo en una línea libre. */
  producto_id: string | null
  codigo: string
  descripcion: string
  cantidad: number
  precio_unitario: number
}

export async function emitirRemitoDirecto(
  clienteId: string,
  lineas: LineaRemito[],
  opciones: {
    descuentaStock?: boolean
    terminalId?: string | null
    serie?: string | null
    observaciones?: string | null
    entrega?: DatosEntrega
    /*
      Remito interno (fase-03, punto 2): sale sin precio y se factura
      después desde Pendientes de facturar. Siempre descuenta stock.
    */
    facturarDespues?: boolean
    /** Quién dejó pasar a un cliente con deuda vencida (respuesta 7 de Lucas). */
    vencidoAutorizadoPor?: string | null
    /*
      Desde el 13/11 también salen por acá la proforma a convenir (con
      facturarDespues) y su comprobante de entrega (sin mover stock).
    */
    tipo?: 'remito' | 'comprobante_interno' | 'comprobante_entrega'
  } = {},
): Promise<{ id: string; serie: string; numero: number }> {
  if (!lineas.length) throw new Error('El remito no tiene ninguna línea.')
  const tipo = opciones.tipo ?? 'remito'
  const facturarDespues = opciones.facturarDespues ?? false
  const descuentaStock =
    tipo !== 'comprobante_entrega' && (facturarDespues || (opciones.descuentaStock ?? true))

  const serie = (opciones.serie ?? '').trim() || 'T'
  const id = crypto.randomUUID()
  const numero = await reservarNumeroNoFiscal(tipo, serie)

  const datos = {
    p_cliente_id: clienteId,
    p_lineas: lineas.map((l) => ({
      producto_id: l.producto_id,
      codigo: l.codigo,
      descripcion: l.descripcion,
      cantidad: l.cantidad,
      precio_unitario: l.precio_unitario,
    })),
    p_descuenta_stock: descuentaStock,
    p_terminal_id: opciones.terminalId ?? null,
    p_observaciones: opciones.observaciones ?? null,
    p_entrega_domicilio: opciones.entrega?.domicilio ?? null,
    p_entrega_localidad: opciones.entrega?.localidad ?? null,
    p_entrega_contacto: opciones.entrega?.contacto ?? null,
    p_transportista: opciones.entrega?.transportista ?? null,
    p_id: id,
    p_serie: serie,
    p_numero: numero,
    p_ocurrido_en: new Date().toISOString(),
    ...(facturarDespues
      ? { p_facturar_despues: true, p_vencido_autorizado_por: opciones.vencidoAutorizadoPor ?? null }
      : {}),
    ...(tipo !== 'remito' ? { p_tipo: tipo } : {}),
  }

  /*
    El remito interno lo puede rechazar la base —sin cuenta corriente,
    con deuda vencida sin autorizar—. Con conexión se le pregunta antes
    de guardarlo acá: el rechazo se ve en el mostrador y no queda un
    papel impreso que la base no va a aceptar. Sin conexión, el mostrador
    ya hizo las mismas preguntas con su copia.
  */
  let yaSubido = false
  if (facturarDespues && navigator.onLine) {
    const { error } = await supabase.rpc('emitir_remito_directo', datos)
    /*
      Si la base contestó, el rechazo se muestra, sea una regla escrita
      (P0001) o cualquier otra: guardarlo igual dejaba un papel impreso
      que nunca subía (19/11). Sólo la falta de respuesta —sin código—
      sigue al camino sin conexión.
    */
    if (error?.code) throw new Error(error.message)
    yaSubido = !error
  }

  // Igual que el otro camino: se guarda acá primero, siempre. Es lo que
  // permite imprimir el papel en el acto, y sin conexión es lo único
  // que hay.
  await emitirRemitoDirectoLocal({
    id,
    serie,
    numero,
    clienteId,
    lineas,
    descuentaStock,
    observaciones: opciones.observaciones ?? null,
    entrega: opciones.entrega,
    tipo,
  })
  if (yaSubido) return { id, serie, numero }

  if (navigator.onLine && !facturarDespues) {
    const { error } = await supabase.rpc('emitir_remito_directo', datos)
    if (!error) return { id, serie, numero }
  }

  await encolar(id, [
    {
      tipo: 'rpc',
      tabla: 'emitir_remito_directo',
      datos,
      descripcion: numeroNoFiscal(tipo, serie, numero),
    },
  ])

  return { id, serie, numero }
}

export interface ResumenNoFiscal {
  id: string
  tipo_clave: TipoNoFiscal
  serie: string
  numero: number
  fecha: string
  receptor_nombre: string
  total: number
  estado: string
}

/** Lo emitido para una venta. Para mostrar el número recién sacado. */
export async function noFiscalesDeVenta(ventaId: string): Promise<ResumenNoFiscal[]> {
  const { data, error } = await supabase
    .from('comprobante_no_fiscal')
    .select('id, tipo_clave, serie, numero, fecha, receptor_nombre, total, estado')
    .eq('venta_id', ventaId)
    .order('creado_en', { ascending: false })
  if (error) throw new Error(error.message)
  return (data ?? []) as unknown as ResumenNoFiscal[]
}

/*
  Marca si la venta se cobra con factura o sin ella.

  El candado —el permiso propio— lo verifica la base. Acá no se repite:
  una regla escrita en dos lugares se separa con el tiempo, y el día que
  se separe nadie sabe cuál tiene razón. Desde el 20/10 vale para
  cualquier cliente, también un Responsable Inscripto.
*/
export async function marcarDocumentacion(
  ventaId: string,
  documentacion: 'fiscal' | 'no_fiscal' | 'a_facturar',
): Promise<void> {
  const { error } = await supabase.rpc('marcar_documentacion_venta', {
    p_venta_id: ventaId,
    p_documentacion: documentacion,
  })
  if (error) throw new Error(error.message)
}

export interface LineaNoFiscal {
  orden: number
  codigo_producto: string
  descripcion: string
  cantidad: number
  precio_unitario: number
  importe: number
  /** Productos asociados: el concepto bajo el que se imprime. */
  concepto?: string | null
  /** En un renglón de concepto, los productos que se llevó de verdad. */
  asociados?: LineaNoFiscal[]
}

/*
  El remito acompaña a la mercadería: muestra lo que se llevó, siempre.
  El presupuesto y el comprobante interno, como la factura, muestran el
  concepto de los productos asociados.
*/
const conConceptos = (tipo: string, lineas: LineaNoFiscal[]) =>
  tipo === 'remito' || tipo === 'comprobante_entrega'
    ? lineas
    : agruparPorConcepto(lineas, { porAlicuota: false })

/*
  El documento completo, para imprimirlo.

  Mirá lo que NO está en este tipo: no hay `cae`, no hay `clase`, no hay
  alícuotas de IVA. No es una omisión: es la garantía. Un componente que
  recibe esto no tiene de dónde sacar un CAE aunque alguien se lo pida,
  y por eso ningún camino de código puede imprimir algo con aspecto de
  factura.
*/
export interface NoFiscalCompleto {
  /** Sólo el remito: si tocó el inventario o documenta un compromiso. */
  descuenta_stock?: boolean
  id: string
  tipo_clave: TipoNoFiscal
  tipo_descripcion: string
  serie: string
  numero: number
  fecha: string
  estado: string
  receptor_nombre: string
  receptor_documento: string | null
  receptor_documento_sigla: string
  receptor_condicion: string
  receptor_domicilio: string | null
  total: number
  observaciones: string | null
  valido_hasta: string | null
  entrega_domicilio: string | null
  entrega_localidad: string | null
  entrega_contacto: string | null
  transportista: string | null
  venta_codigo: string | null
  creado_en: string
  lineas: LineaNoFiscal[]
  emisor: Record<string, string>
}

export async function obtenerNoFiscalCompleto(id: string): Promise<NoFiscalCompleto> {
  /*
    Sin conexión se imprime desde la copia local.

    Es la razón de ser de todo esto: el remito recién emitido tiene que
    poder salir de la impresora aunque el servidor no exista todavía
    para él. Sale con una etiqueta menos —la sigla del documento del
    cliente y su condición de IVA viven en tablas que la terminal no
    replica— y con todo lo demás.
  */
  const desdeLaCopiaLocal = async () => {
    const local = await obtenerNoFiscalLocal(id)
    if (!local) return null
    return {
      ...local.doc,
      tipo_clave: local.doc.tipo_clave as TipoNoFiscal,
      tipo_descripcion: ETIQUETA_NO_FISCAL[local.doc.tipo_clave as TipoNoFiscal] ?? '',
      lineas: conConceptos(local.doc.tipo_clave, local.lineas),
      emisor: local.emisor,
    }
  }

  if (!navigator.onLine) {
    const local = await desdeLaCopiaLocal()
    if (!local) {
      throw new Error(
        'Ese comprobante no está en esta computadora y no hay conexión para traerlo.',
      )
    }
    return local
  }

  const { data: d, error } = await supabase
    .from('comprobante_no_fiscal')
    .select(
      `id, tipo_clave, serie, numero, fecha, estado, total, observaciones, valido_hasta,
       entrega_domicilio, entrega_localidad, entrega_contacto, transportista, descuenta_stock,
       receptor_nombre, receptor_documento, receptor_domicilio, creado_en,
       tipo:tipo_clave(descripcion),
       condicion:receptor_condicion_iva_id(descripcion),
       documento:receptor_tipo_documento_id(sigla),
       venta:venta_id(codigo)`,
    )
    .eq('id', id)
    .single()

  if (error || !d) {
    /*
      Con conexión, uno recién emitido puede no haber subido todavía
      —espera en la bandeja de «sin enviar»—. Se imprime de la copia de
      esta PC, como sin conexión.
    */
    const local = await desdeLaCopiaLocal()
    if (local) return local
    throw new Error(error?.message ?? 'No se encontró el comprobante.')
  }

  // PostgREST devuelve las relaciones como objeto o como arreglo de uno
  // según cómo infiera la cardinalidad. Se normaliza acá, igual que en
  // el comprobante fiscal.
  const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)
  const tipo = uno(d.tipo as never) as { descripcion: string } | null
  const cond = uno(d.condicion as never) as { descripcion: string } | null
  const doc = uno(d.documento as never) as { sigla: string } | null
  const vta = uno(d.venta as never) as { codigo: string } | null

  const [lineas, emisor] = await Promise.all([
    supabase
      .from('comprobante_no_fiscal_linea')
      .select('orden, codigo_producto, descripcion, cantidad, precio_unitario, importe, venta_linea:venta_linea_id(concepto)')
      .eq('comprobante_no_fiscal_id', id)
      .order('orden'),
    datosEmisor(),
  ])

  return {
    id: d.id as string,
    tipo_clave: d.tipo_clave as TipoNoFiscal,
    tipo_descripcion: tipo?.descripcion ?? '',
    serie: d.serie as string,
    numero: d.numero as number,
    fecha: d.fecha as string,
    estado: d.estado as string,
    receptor_nombre: d.receptor_nombre as string,
    receptor_documento: d.receptor_documento as string | null,
    receptor_documento_sigla: doc?.sigla ?? '',
    receptor_condicion: cond?.descripcion ?? '',
    receptor_domicilio: d.receptor_domicilio as string | null,
    total: Number(d.total),
    observaciones: d.observaciones as string | null,
    valido_hasta: d.valido_hasta as string | null,
    entrega_domicilio: d.entrega_domicilio as string | null,
    entrega_localidad: d.entrega_localidad as string | null,
    entrega_contacto: d.entrega_contacto as string | null,
    transportista: d.transportista as string | null,
    venta_codigo: vta?.codigo ?? null,
    creado_en: d.creado_en as string,
    lineas: conConceptos(
      d.tipo_clave as string,
      (
        (lineas.data ?? []) as unknown as (LineaNoFiscal & {
          venta_linea: { concepto: string | null } | { concepto: string | null }[] | null
        })[]
      ).map(({ venta_linea, ...l }) => ({
        ...l,
        cantidad: Number(l.cantidad),
        precio_unitario: Number(l.precio_unitario),
        importe: Number(l.importe),
        concepto: uno(venta_linea)?.concepto ?? null,
      })),
    ),
    emisor,
  }
}

/** La leyenda que hace que este papel no se pueda confundir con una factura. */
export const LEYENDA_NO_FISCAL = 'DOCUMENTO NO VÁLIDO COMO FACTURA'

export interface FilaNoFiscal {
  id: string
  tipo_clave: TipoNoFiscal
  serie: string
  numero: number
  fecha: string
  receptor_nombre: string
  total: number
  estado: string
  valido_hasta: string | null
  entrega_localidad: string | null
  transportista: string | null
  /*
    Sólo el remito. En false documenta mercadería que todavía no entró
    al local: no tocó el inventario. Se muestra en el listado porque un
    remito que no descontó y uno que sí se ven idénticos, y son cosas
    muy distintas para quien mira el stock.
  */
  descuenta_stock: boolean
  /** En una proforma: salió a precio a convenir (13/11). Sin venta todavía, espera el precio. */
  facturar_despues?: boolean
  venta_id: string | null
  /** La factura en que terminó, si se facturó. */
  convertido_en_comprobante_id: string | null
  venta_codigo: string | null
  venta_estado: string | null
  /** La de la venta: una proforma cobrada «A cuenta corriente» espera su factura en Por facturar. */
  venta_documentacion: string | null
}

/** Todo lo que cumple los filtros, en el orden elegido, de a mil: para bajar el Excel entero. */
export async function todosLosNoFiscales(
  tipo: TipoNoFiscal | 'todos',
  filtros: Filtros | undefined,
  orden: PedidoDePagina['orden'],
): Promise<FilaNoFiscal[]> {
  const todas: FilaNoFiscal[] = []
  for (let desde = 0; ; desde += 1000) {
    const { filas, total } = await listarNoFiscales(tipo, filtros, { desde, hasta: desde + 999, orden })
    todas.push(...filas)
    if (!filas.length || desde + 1000 >= total) return todas
  }
}

/**
  Una página (de a 50) del tipo, del más nuevo al más viejo o en el orden
  elegido, que pone la base sobre todos. Con filtros de la búsqueda
  avanzada, los que cumplen, de cualquier fecha.
*/
export async function listarNoFiscales(
  tipo: TipoNoFiscal | 'todos',
  filtros: Filtros | undefined,
  pagina: PedidoDePagina,
): Promise<{ filas: FilaNoFiscal[]; total: number }> {
  const armar = (desde: number, hasta: number) => {
  let q = supabase
    .from('comprobante_no_fiscal')
    .select(
      `id, tipo_clave, serie, numero, fecha, receptor_nombre, total, estado, valido_hasta,
       entrega_localidad, transportista, descuenta_stock, facturar_despues, venta_id, convertido_en_comprobante_id,
       venta:venta_id(codigo, estado, documentacion)`,
      { count: 'exact' },
    )
    .range(desde, hasta)

  if (tipo !== 'todos') q = q.eq('tipo_clave', tipo)
  if (filtros) {
    q = aplicarFiltros(q, filtros, {
      fecha: 'fecha',
      persona: 'receptor_nombre',
      numero: 'numero',
      serie: 'serie',
      estado: 'estado',
    })
  }
  return ordenarEnLaBase(
    q,
    pagina.orden,
    {
      tipo: 'tipo_clave',
      numero: ['serie', 'numero'],
      fecha: 'fecha',
      cliente: 'receptor_nombre',
      total: 'total',
      estado: 'estado',
      destino: 'entrega_localidad',
      transporte: 'transportista',
      stock: 'descuenta_stock',
      venta: 'venta(codigo)',
    },
    [['creado_en', false], ['id', false]],
  )
  }

  const { filas: data, total } = await pedirPagina<unknown>(armar, pagina)

  type V = { codigo: string; estado: string; documentacion: string }
  const filas = (data as unknown as (Omit<FilaNoFiscal, 'venta_codigo' | 'venta_estado' | 'venta_documentacion'> & {
    venta: V | V[] | null
  })[]).map((f) => {
    const v = Array.isArray(f.venta) ? f.venta[0] : f.venta
    return {
      ...f,
      total: Number(f.total),
      venta_codigo: v?.codigo ?? null,
      venta_estado: v?.estado ?? null,
      venta_documentacion: v?.documentacion ?? null,
    }
  })
  return { filas, total }
}

/*
  Anular, con motivo.

  El motivo lo exige la base, no la pantalla: un comprobante que se le
  entregó a alguien y después desaparece sin explicación es exactamente
  lo que este módulo tiene prohibido. Si era un remito, la base también
  devuelve la mercadería al stock.
*/
export async function anularNoFiscal(id: string, motivo: string): Promise<void> {
  const { error } = await supabase.rpc('anular_comprobante_no_fiscal', {
    p_id: id,
    p_motivo: motivo,
  })
  if (error) throw new Error(error.message)
}

export interface RemitoSinCobrar {
  id: string
  serie: string
  numero: number
  fecha: string
  receptor_nombre: string
  total: number
  entrega_domicilio: string | null
  entrega_localidad: string | null
  venta_codigo: string
  dias: number
}

/*
  Remitos entregados cuya venta todavía no se cobró.

  Es stock que salió del local y plata que no entró. Sin este panel un
  remito olvidado no aparece en ninguna pantalla: el inventario está
  bien —la mercadería realmente no está— pero nadie está mirando que
  falta cobrarla.
*/
export async function remitosSinCobrar(): Promise<RemitoSinCobrar[]> {
  // Todos, de a mil: la pantalla muestra de a 50.
  const data = await todasLasFilas<RemitoSinCobrar>((desde, hasta) =>
    supabase
      .from('remito_sin_cobrar')
      .select('id, serie, numero, fecha, receptor_nombre, total, entrega_domicilio, entrega_localidad, venta_codigo, dias')
      .order('dias', { ascending: false })
      .order('id')
      .range(desde, hasta),
  )
  return data.map((r) => ({
    ...r,
    total: Number(r.total),
    dias: Number(r.dias),
  }))
}

export interface VentaParaRemitir {
  id: string
  codigo: string
  estado: string
  total: number
  ocurrido_en: string
  cliente_nombre: string
  cliente_domicilio: string | null
  cliente_localidad: string | null
  cliente_telefono: string | null
}

/*
  Las ventas a las que se les puede hacer un remito.

  Se excluyen las anuladas y las que ya tienen uno emitido. Un segundo
  remito sobre la misma venta es un caso real —una entrega parcial y
  después el resto— pero exige elegir qué líneas van en cada uno, y eso
  es trabajo aparte: hacerlo mal duplicaría la salida de stock.
*/
export async function ventasParaRemitir(busqueda: string): Promise<VentaParaRemitir[]> {
  // De a mil: con una sola consulta el servidor corta en mil sin avisar.
  const conRemito = await todasLasFilas<{ venta_id: string }>((desde, hasta) =>
    supabase
      .from('comprobante_no_fiscal')
      .select('venta_id')
      .eq('tipo_clave', 'remito')
      .neq('estado', 'anulado')
      .not('venta_id', 'is', null)
      .order('id')
      .range(desde, hasta),
  )

  const yaTienen = new Set(conRemito.map((r) => r.venta_id))

  let q = supabase
    .from('venta')
    .select(
      `id, codigo, estado, total, ocurrido_en,
       cliente:cliente_id(nombre, calle, numero, piso_depto, localidad, telefono)`,
    )
    .neq('estado', 'anulada')
    .order('ocurrido_en', { ascending: false })
    .limit(100)

  const texto = busqueda.trim()
  if (texto) q = q.ilike('codigo', `%${texto}%`)

  const { data, error } = await q
  if (error) throw new Error(error.message)

  /*
    El remito logístico sale sólo de una venta facturada (Lucas, 13/11):
    un remito con CAI no puede acompañar mercadería sin factura.
  */
  const ids = (data ?? []).map((v) => (v as { id: string }).id)
  const { data: facturadas } = ids.length
    ? await supabase.from('comprobante').select('venta_id').in('venta_id', ids).neq('estado', 'anulado')
    : { data: [] as { venta_id: string }[] }
  const conFactura = new Set((facturadas ?? []).map((f) => f.venta_id as string))

  type Cliente = {
    nombre: string
    calle: string | null
    numero: string | null
    piso_depto: string | null
    localidad: string | null
    telefono: string | null
  }

  return ((data ?? []) as unknown as (Omit<
    VentaParaRemitir,
    'cliente_nombre' | 'cliente_domicilio' | 'cliente_localidad' | 'cliente_telefono'
  > & { cliente: Cliente | Cliente[] | null })[])
    .filter((v) => !yaTienen.has(v.id) && conFactura.has(v.id))
    .map((v) => {
      const c = Array.isArray(v.cliente) ? v.cliente[0] : v.cliente
      const domicilio = [c?.calle, c?.numero, c?.piso_depto].filter(Boolean).join(' ')
      return {
        id: v.id,
        codigo: v.codigo,
        estado: v.estado,
        total: Number(v.total),
        ocurrido_en: v.ocurrido_en,
        cliente_nombre: c?.nombre ?? '—',
        cliente_domicilio: domicilio || null,
        cliente_localidad: c?.localidad ?? null,
        cliente_telefono: c?.telefono ?? null,
      }
    })
}

/** Días que vale un presupuesto, salvo que se diga otra cosa. */
export const DIAS_VALIDEZ_PRESUPUESTO = 15

/*
  El presupuesto que el cliente se lleva a pensar.

  La venta se guarda en BORRADOR, no en la cola de la caja: nadie la está
  esperando para cobrar. Si el cliente vuelve, esa venta ya está armada y
  sólo hay que mandarla a cobrar — no se vuelve a cargar nada, que es
  justamente lo que un presupuesto tiene que ahorrar.

  Necesita conexión, y se avisa antes de armar nada. Un presupuesto que
  se guarda pero no se puede imprimir no le sirve a nadie: el cliente se
  tiene que ir con el papel en la mano.
*/
export async function emitirPresupuesto(
  ventaId: string,
  terminalId: string | null,
  serie: string | null = null,
  diasValidez = DIAS_VALIDEZ_PRESUPUESTO,
): Promise<string> {
  const hasta = new Date()
  hasta.setDate(hasta.getDate() + diasValidez)

  const { id } = await emitirNoFiscal(ventaId, 'presupuesto', terminalId, {
    serie,
    validoHasta: hasta.toISOString().slice(0, 10),
  })
  return id
}

/*
  El cliente volvió: el presupuesto pasa a la cola de la caja.

  No se convierte en factura acá — se convierte en una venta lista para
  cobrar, y la factura sale al cobrarla, por el camino de siempre. Meter
  un segundo camino a la facturación sería tener dos lugares donde se
  decide lo mismo.
*/
/*
  El presupuesto que vuelve al mostrador (auditoría de integralidad, 9).

  El cliente vuelve con el papel; en el buscador del mostrador se
  escribe «PRE» y el número —«pre 12», «PRE CAJA1-00000012»— y aparece,
  para mandarlo a caja sin ir a Presupuestos. Pide un dígito después de
  «pre»: un producto que empieza con esas letras («Premium») no lo
  dispara.
*/
const ES_PRESUPUESTO = /^\s*pre(?:supuesto)?[\s.:#°º-]*((?:[a-z]*\d+[\s/-]+)?\d+)$/i

export function numeroDePresupuesto(texto: string): string | null {
  return ES_PRESUPUESTO.exec(texto)?.[1].trim() ?? null
}

export interface PresupuestoEncontrado {
  id: string
  serie: string
  numero: number
  fecha: string
  receptor_nombre: string
  total: number
  estado: string
  valido_hasta: string | null
  venta_id: string | null
  venta_estado: string | null
}

export async function presupuestosPorNumero(texto: string): Promise<PresupuestoEncontrado[]> {
  const escrito = numeroDePresupuesto(texto)
  if (!escrito) return []
  const leido = leerPapel(escrito)
  if (!leido) return []
  const { serie, numero } = leido

  const { data, error } = await supabase
    .from('comprobante_no_fiscal')
    .select('id, serie, numero, fecha, receptor_nombre, total, estado, valido_hasta, venta_id, venta:venta_id(estado)')
    .eq('tipo_clave', 'presupuesto')
    .eq('numero', numero)
    .order('creado_en', { ascending: false })
    .limit(10)
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as (Omit<PresupuestoEncontrado, 'venta_estado'> & {
    venta: { estado: string } | { estado: string }[] | null
  })[])
    .filter((p) => mismaSerie(p.serie, serie))
    .map(({ venta, ...p }) => {
      const v = Array.isArray(venta) ? venta[0] : venta
      return { ...p, total: Number(p.total), venta_estado: v?.estado ?? null }
    })
}

export async function mandarPresupuestoACaja(ventaId: string): Promise<void> {
  const { error } = await supabase
    .from('venta')
    .update({ estado: 'en_caja', enviada_caja_en: new Date().toISOString() })
    .eq('id', ventaId)
    .eq('estado', 'borrador')
  if (error) throw new Error(error.message)
}

/*
  El listado a Excel.

  "Registro, veo y exporto" — punto 12 de Lucas, que él mismo planteó
  como criterio y no como pedido. Un listado que no se puede sacar del
  sistema obliga a copiarlo a mano, y ahí es donde aparecen los números
  que no coinciden con nada.

  Sale como .xlsx (ver `listadoAExcel`): abre con doble clic y con las
  columnas separadas en cualquier Excel, y el total viaja como número.
*/
export function noFiscalesAListado(filas: FilaNoFiscal[]): Listado {
  return {
    columnas: [
      { titulo: 'Tipo', ancho: 24 },
      { titulo: 'Numero', ancho: 20 },
      { titulo: 'Fecha', tipo: 'fecha' },
      { titulo: 'Cliente', ancho: 30 },
      { titulo: 'Total', tipo: 'importe' },
      { titulo: 'Estado' },
      { titulo: 'Destino', ancho: 18 },
      { titulo: 'Transporte', ancho: 18 },
      { titulo: 'Venta' },
    ],
    filas: filas.map((f) => [
      ETIQUETA_NO_FISCAL[f.tipo_clave],
      numeroNoFiscal(f.tipo_clave, f.serie, f.numero),
      f.fecha,
      f.receptor_nombre,
      f.total,
      f.estado,
      f.entrega_localidad ?? null,
      f.transportista ?? null,
      f.venta_codigo ?? null,
    ]),
  }
}

/*
  El comprobante de entrega (propuesta aprobada el 13/11).

  Sale solo después de la factura o la proforma en cada venta a cuenta
  corriente o fiada: la mercadería se va sin pagar y alguien firma que
  la recibió. Sin precios, con los productos de verdad y la factura o
  proforma a la que corresponde.

  Lo que corresponde va en las observaciones, a propósito: así se
  imprime igual en el rollo, en la hoja A4 y sin conexión, y queda
  guardado con el papel aunque la factura se anule después.
*/
export async function emitirComprobanteDeEntrega(
  ventaId: string,
  terminal: { id: string; prefijo?: string | null } | null,
  corresponde: string,
): Promise<{ id: string; numero: string }> {
  const emitido = await emitirNoFiscal(ventaId, 'comprobante_entrega', terminal?.id ?? null, {
    serie: terminal?.prefijo ?? null,
    observaciones: `Corresponde a ${corresponde}.`,
  })
  return { id: emitido.id, numero: numeroNoFiscal('comprobante_entrega', emitido.serie, emitido.numero) }
}

/*
  «A convenir» desde la caja (23/11): la venta de la cola sale como
  proforma a convenir, con su comprobante de entrega, y deja la cola.
  Todo en el servidor y de una vez; necesita conexión. Los números los
  reserva esta PC, como en el mostrador.
*/
export async function ventaAProformaAConvenir(
  ventaId: string,
  terminal: { id: string; prefijo?: string | null },
  vencidoAutorizadoPor: string | null,
): Promise<{ proforma: { id: string; numero: string }; entrega: { id: string; numero: string } }> {
  if (!navigator.onLine) throw new Error('A convenir necesita conexión.')
  const serie = (terminal.prefijo ?? '').trim() || 'T'
  const numeroProforma = await reservarNumeroNoFiscal('comprobante_interno', serie)
  const numeroEntrega = await reservarNumeroNoFiscal('comprobante_entrega', serie)
  const { data, error } = await supabase.rpc('venta_a_proforma_a_convenir', {
    p_venta_id: ventaId,
    p_terminal_id: terminal.id,
    p_serie: serie,
    p_numero_proforma: numeroProforma,
    p_numero_entrega: numeroEntrega,
    p_vencido_autorizado_por: vencidoAutorizadoPor,
  })
  if (error) throw new Error(error.message)
  const r = data as { proforma_id: string; entrega_id: string }
  return {
    proforma: { id: r.proforma_id, numero: numeroNoFiscal('comprobante_interno', serie, numeroProforma) },
    entrega: { id: r.entrega_id, numero: numeroNoFiscal('comprobante_entrega', serie, numeroEntrega) },
  }
}

/** «Factura B 0003-00001234», para nombrarla en el comprobante de entrega. */
export async function nombreDeFactura(comprobanteId: string): Promise<string | null> {
  if (!navigator.onLine) return null
  const { data } = await supabase
    .from('comprobante')
    .select('numero, punto_venta:punto_venta_id(numero), tipo:tipo_comprobante_id(descripcion)')
    .eq('id', comprobanteId)
    .maybeSingle()
  if (!data) return null
  const d = data as unknown as {
    numero: number | null
    punto_venta: { numero: number } | null
    tipo: { descripcion: string } | null
  }
  if (!d.numero) return null
  const pv = String(d.punto_venta?.numero ?? 0).padStart(4, '0')
  return `${d.tipo?.descripcion ?? 'Factura'} ${pv}-${String(d.numero).padStart(8, '0')}`
}
