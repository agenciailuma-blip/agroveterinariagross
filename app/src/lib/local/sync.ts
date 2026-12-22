import { supabase } from '@/lib/supabase'
import { db, normalizar } from '@/lib/local/db'
import type { ClienteLocal, OperacionAbierta, OperacionPendiente, VentaLocal } from '@/lib/local/db'
import {
  BaseLocalBloqueada,
  cifrarObjeto,
  descifrarObjeto,
  sellarCliente,
  sellarVenta,
} from '@/lib/local/cifrado'
import {
  hayQueBajar,
  leerNovedades,
  marcaDeLaCola,
  quedoComoSeDescribio,
  tocanLosCatalogos,
  type Novedades,
} from '@/lib/local/novedades'

/*
  ─────────────────────────────────────────────────────────────
  Motor de sincronización

  Dos direcciones, con reglas distintas porque los datos son distintos:

  BAJADA — datos maestros. Manda el servidor. Se piden las filas
  cambiadas desde el último cursor y se pisan las locales. No hay
  conflicto posible: la terminal no los edita.

  SUBIDA — hechos. Manda la terminal, porque es donde ocurrieron. Se
  envían en el orden en que se crearon y con el id que ya traen, así un
  reenvío choca contra la clave primaria en vez de duplicar.

  El cursor sólo avanza cuando la tanda entra completa. Si falla a la
  mitad, el próximo intento vuelve a traer lo mismo: repetir es barato,
  perder un cambio no.
  ─────────────────────────────────────────────────────────────
*/

const LOTE = 500

interface Definicion {
  tabla: string
  origen: string
  columnas: string
  clave?: string
  /**
    Lo que identifica cada fila en el servidor, para ordenar las que
    cambiaron en el mismo instante (ver recorrerPorFecha). Por omisión, id.
  */
  orden?: string[]
  /** Adapta la fila del servidor a la forma local. Puede cifrar, por eso es asíncrona. */
  mapear?: (fila: Record<string, unknown>) => Record<string, unknown> | Promise<Record<string, unknown>>
}

const MAESTROS: Definicion[] = [
  {
    tabla: 'producto',
    origen: 'producto',
    columnas:
      'id, codigo, nombre_interno, nombre_publico, precio_venta, unidad_medida, alicuota_iva_id, condicion_iva, categoria_id, marca_id, activo, revisado_en, actualizado_en, eliminado_en, envase_id, cantidad_por_envase, precio_en_cada_venta',
    mapear: (f) => ({
      ...f,
      busqueda: normalizar(`${f.codigo ?? ''} ${f.nombre_interno ?? ''} ${f.nombre_publico ?? ''}`),
    }),
  },
  {
    tabla: 'codigo_barra',
    origen: 'producto_codigo_barra',
    columnas: 'id, producto_id, codigo, eliminado_en, actualizado_en',
  },
  { tabla: 'saldo', origen: 'stock_saldo', columnas: 'producto_id, cantidad, actualizado_en', orden: ['producto_id'] },
  {
    tabla: 'umbral',
    origen: 'umbral_stock',
    columnas: 'id, ambito, producto_id, categoria_id, bajo, critico, actualizado_en, eliminado_en',
  },
  {
    tabla: 'cliente',
    origen: 'cliente',
    columnas:
      'id, codigo, nombre, numero_documento, tipo_documento_id, calle, numero, localidad, condicion_iva_id, iibb_percepcion_excluido, descuento_porcentaje, lista_precio_id, cuenta_corriente, precio_a_convenir, limite_credito, dias_vencimiento, activo, actualizado_en, eliminado_en',
    /*
      La búsqueda se arma con el nombre en claro y después se cifra junto
      con él: es una copia del nombre, y dejarla legible sería dejar el
      nombre legible con otro nombre de campo.

      El domicilio se arma acá de la misma manera que lo arma el
      servidor al emitir —calle, número y localidad, y nulo si no hay
      nada—, para que la factura que sale sin internet diga exactamente
      lo mismo que la que sale con internet.
    */
    mapear: (f) => {
      /*
        Las tres partes de la dirección se descartan después de juntarlas.

        Si se guardaran tal como vienen quedarían en claro en el disco de
        la terminal, al lado del domicilio cifrado: el mismo dato
        personal, dos veces, una de ellas legible. Es exactamente el
        error que ya apareció el 14/09 con el nombre para llamar.
      */
      const { calle, numero, localidad, ...resto } = f
      return sellarCliente({
        ...resto,
        domicilio:
          [calle, numero, localidad]
            .map((p) => String(p ?? '').trim())
            .filter(Boolean)
            .join(' ') || null,
        busqueda: normalizar(`${f.nombre ?? ''} ${f.numero_documento ?? ''} ${f.codigo ?? ''}`),
      } as unknown as ClienteLocal) as unknown as Promise<Record<string, unknown>>
    },
  },
  {
    tabla: 'lista_precio',
    origen: 'lista_precio',
    columnas: 'id, nombre, ajuste_porcentaje, es_predeterminada, activo, actualizado_en, eliminado_en',
  },
  {
    tabla: 'medio_pago',
    origen: 'medio_pago',
    columnas:
      'id, nombre, tipo, lista_precio_id, admite_cuotas, cuotas_maximas, afecta_caja, orden, activo, actualizado_en, eliminado_en',
  },
  {
    tabla: 'cuota',
    origen: 'medio_pago_cuota',
    columnas: 'medio_pago_id, cuotas, recargo_porcentaje, activo, actualizado_en',
    orden: ['medio_pago_id', 'cuotas'],
    mapear: (f) => ({ ...f, clave: `${f.medio_pago_id}-${f.cuotas}` }),
  },
  { tabla: 'configuracion', origen: 'configuracion', columnas: 'clave, valor, actualizado_en', orden: ['clave'] },
  {
    tabla: 'punto_venta',
    origen: 'punto_venta',
    columnas:
      'id, numero, nombre, es_respaldo, regimen_caea, activo, actualizado_en, eliminado_en',
  },
  /*
    El CAEA de la quincena, antes del corte.

    Se baja como cualquier otra tabla porque es lo que permite facturar
    sin internet: el código tiene que estar en la máquina ANTES de que
    se caiga la conexión. Bajarlo durante el corte no se puede, y
    pedírselo a ARCA tampoco.
  */
  {
    tabla: 'caea',
    origen: 'caea',
    columnas:
      'id, codigo, periodo, quincena, fecha_desde, fecha_hasta, fecha_tope_informar, estado, ambiente, actualizado_en',
  },
  {
    tabla: 'saldo_cuenta_corriente',
    origen: 'cuenta_corriente_saldo',
    columnas: 'cliente_id, saldo, pendientes, actualizado_en',
    orden: ['cliente_id'],
  },
  /*
    Hasta dónde llegó la numeración de cada serie.

    Es el piso desde el que numera la terminal cuando emite sin
    conexión. Sin esto empezaría de cero y pisaría comprobantes que ya
    existen — y un comprobante emitido con CAEA ya se entregó impreso,
    así que no se puede renumerar después.
  */
  {
    tabla: 'secuencia',
    origen: 'secuencia_comprobante',
    columnas: 'punto_venta_id, tipo_comprobante_id, ultimo_numero, actualizado_en',
    orden: ['punto_venta_id', 'tipo_comprobante_id'],
    mapear: (f) => ({ ...f, clave: `${f.punto_venta_id}-${f.tipo_comprobante_id}` }),
  },
]

/*
  Las clasificaciones viven en cinco tablas iguales. Se guardan en una
  sola local con un campo tipo: son pocas filas y así el motor no
  necesita cinco definiciones que sólo cambian de nombre.
*/
const REFERENCIAS = ['categoria', 'marca', 'presentacion', 'animal', 'etapa_vida']

const INICIO = '1970-01-01T00:00:00Z'

async function leerCursor(tabla: string) {
  const c = await db.cursor.get(tabla)
  return c?.cursor ?? INICIO
}

async function guardarCursor(tabla: string, cursor: string) {
  await db.cursor.put({ tabla, cursor, sincronizado_en: new Date().toISOString() })
}

/*
  ─────────────────────────────────────────────────────────────
  Recorrer una tabla por fecha de cambio, sin perder filas

  Se pide de a LOTE, ordenado por actualizado_en, y la tanda siguiente
  arranca después de la última fecha. El problema son los empates: si
  muchas filas cambiaron en el mismo instante —una importación las
  guarda de a 200 con la misma hora— y la tanda se corta en el medio de
  ese grupo, las que quedaron afuera tienen la misma fecha que el
  cursor, y «después de» no las vuelve a traer nunca.

  Pasó de verdad: el 22/10 el mostrador no encontraba Credelio. Los
  2.281 productos del sistema anterior entraron el 19/10 de a 200 con la misma
  hora, las tandas de 500 cortaban grupos por la mitad, y a las PC les
  faltaba buena parte del catálogo. Con internet no se notaba: busca en
  el servidor.

  Por eso, cuando una tanda llega llena, antes de seguir se bajan
  enteras las filas de la última fecha —de a LOTE, ordenadas por lo que
  las identifica, para que ninguna se repita ni se saltee—, y recién
  entonces se sigue después de esa fecha. Funciona aunque sean miles en
  el mismo instante.

  Las dos consultas llegan como funciones para poder probarlo sin red
  (sync.prueba.ts).
  ─────────────────────────────────────────────────────────────
*/
export type Fila = Record<string, unknown>

export async function recorrerPorFecha(
  desde: string,
  despuesDe: (cursor: string) => Promise<Fila[]>,
  enElInstante: (fecha: string, desdeFila: number) => Promise<Fila[]>,
  guardar: (filas: Fila[]) => Promise<void>,
  lote = LOTE,
): Promise<{ cursor: string; total: number }> {
  let cursor = desde
  let total = 0
  for (;;) {
    const filas = await despuesDe(cursor)
    if (!filas.length) break
    await guardar(filas)
    total += filas.length
    const ultima = String(filas[filas.length - 1].actualizado_en)

    if (filas.length < lote) {
      cursor = ultima
      break
    }
    // Tanda llena: puede haber más filas en el mismo instante que la última.
    for (let i = 0; ; i += lote) {
      const empatadas = await enElInstante(ultima, i)
      if (empatadas.length) await guardar(empatadas)
      if (empatadas.length < lote) break
    }
    cursor = ultima
  }
  return { cursor, total }
}

async function bajarTabla(def: Definicion) {
  const desde = await leerCursor(def.tabla)
  const orden = def.orden ?? ['id']

  // Se adapta —y se cifra— antes de escribir: esperar el cifrado con la
  // escritura ya empezada es lo que cierra las transacciones de IndexedDB.
  const guardar = async (filas: Fila[]) => {
    const listas = await Promise.all(filas.map((f) => (def.mapear ? def.mapear(f) : f)))
    await db.table(def.tabla).bulkPut(listas)
  }

  // Se pagina por cursor y no por offset: si algo cambia mientras se
  // baja, offset saltea filas y el cursor no.
  const despuesDe = async (cursor: string) => {
    const { data, error } = await supabase
      .from(def.origen)
      .select(def.columnas)
      .gt('actualizado_en', cursor)
      .order('actualizado_en')
      .limit(LOTE)
    if (error) throw new Error(`${def.origen}: ${error.message}`)
    return (data ?? []) as unknown as Fila[]
  }

  const enElInstante = async (fecha: string, desdeFila: number) => {
    let q = supabase.from(def.origen).select(def.columnas).eq('actualizado_en', fecha)
    for (const c of orden) q = q.order(c)
    const { data, error } = await q.range(desdeFila, desdeFila + LOTE - 1)
    if (error) throw new Error(`${def.origen}: ${error.message}`)
    return (data ?? []) as unknown as Fila[]
  }

  const { cursor, total } = await recorrerPorFecha(desde, despuesDe, enElInstante, guardar)
  if (total) await guardarCursor(def.tabla, cursor)
  return total
}

/*
  Los catálogos fiscales de ARCA.

  Son los códigos con los que se arma un comprobante: las alícuotas de
  IVA, qué clase de factura le corresponde a cada condición frente al
  IVA, los tipos de comprobante y los tipos de documento. Sin esto, la
  terminal no puede armar una factura sin internet.

  Se bajan ENTEROS y no por cursor: no tienen fecha de actualización
  —son códigos de ARCA, no datos nuestros— y entre las cuatro no llegan
  a treinta filas. Pedirlas cada vez cuesta menos que llevarles la
  cuenta de qué cambió.
*/
const CATALOGOS_FISCALES = [
  { tabla: 'alicuota_iva', columnas: 'id, descripcion, porcentaje, activo' },
  { tabla: 'condicion_iva', origen: 'condicion_iva_receptor', columnas: 'id, descripcion, tipo_comprobante, activo' },
  { tabla: 'tipo_comprobante', columnas: 'id, descripcion, clase, familia, activo' },
  { tabla: 'tipo_documento', columnas: 'id, descripcion, sigla, activo' },
] as const

async function bajarCatalogosFiscales() {
  let total = 0
  for (const c of CATALOGOS_FISCALES) {
    const origen = 'origen' in c ? c.origen : c.tabla
    // El cliente de Supabase no puede deducir el tipo de una lista de
    // columnas que se arma acá arriba: se le dice que es texto y listo.
    const { data, error } = await supabase.from(origen).select(c.columnas as string)
    if (error) throw new Error(`${origen}: ${error.message}`)

    const filas = (data ?? []) as unknown as Record<string, unknown>[]
    if (!filas.length) continue

    await db.table(c.tabla).bulkPut(filas)
    total += filas.length
  }
  return total
}

/*
  Las categorías bajan también con su madre (`padre_id`), para que sin
  conexión una subcategoría use el aviso de stock de su madre, como en
  el servidor. Las que se bajaron antes del 15/12 no lo traen: la
  versión 7 de la bajada las vuelve a pedir enteras, una sola vez.
*/
const columnasDeReferencia = (tipo: string) =>
  tipo === 'categoria' ? 'id, nombre, padre_id, actualizado_en, eliminado_en' : 'id, nombre, actualizado_en, eliminado_en'

async function bajarReferencias(tipos: string[]) {
  let total = 0
  for (const tipo of tipos) {
    const clave = `referencia:${tipo}`
    const desde = await leerCursor(clave)
    const despuesDe = async (cursor: string) => {
      const { data, error } = await supabase
        .from(tipo)
        .select(columnasDeReferencia(tipo))
        .gt('actualizado_en', cursor)
        .order('actualizado_en')
        .limit(LOTE)
      if (error) throw new Error(`${tipo}: ${error.message}`)
      return (data ?? []) as unknown as Fila[]
    }
    const enElInstante = async (fecha: string, desdeFila: number) => {
      const { data, error } = await supabase
        .from(tipo)
        .select(columnasDeReferencia(tipo))
        .eq('actualizado_en', fecha)
        .order('id')
        .range(desdeFila, desdeFila + LOTE - 1)
      if (error) throw new Error(`${tipo}: ${error.message}`)
      return (data ?? []) as unknown as Fila[]
    }
    const guardar = async (filas: Fila[]) => {
      await db.referencia.bulkPut(filas.map((f) => ({ ...f, tipo })) as never)
    }
    const r = await recorrerPorFecha(desde, despuesDe, enElInstante, guardar)
    if (r.total) await guardarCursor(clave, r.cursor)
    total += r.total
  }
  return total
}

/*
  ─────────────────────────────────────────────────────────────
  La cola de la caja

  No usa cursor como los maestros, y es a propósito. La cola es chica
  —lo que espera cobro en un momento dado— y lo que importa no es qué
  cambió sino qué sigue esperando. Se trae la lista completa y se
  reemplaza la local.

  Lo delicado es no resucitar una venta ya cobrada. Si la caja cobró sin
  conexión, la venta quedó marcada 'cobrada' localmente pero el servidor
  todavía la ve 'en_caja' hasta que suba la operación. Traerla de vuelta
  la pondría otra vez en la pantalla del cajero, con la plata ya
  cobrada. Por eso las cobradas localmente se respetan y sólo se borran
  cuando su lote terminó de subir.
  ─────────────────────────────────────────────────────────────
*/
/*
  Decide qué hacer con cada venta de la cola.

  Está separada del acceso a la base a propósito: es la regla que evita
  que una venta ya cobrada vuelva a aparecerle al cajero, y esa regla se
  puede equivocar de formas silenciosas y caras. Aparte, se puede probar
  sin servidor ni IndexedDB de por medio.

  Las tres situaciones:
    · Está en el servidor y no la cobramos → se guarda, es la cola real.
    · La cobramos acá y todavía no subió → se respeta, no se toca.
      Traerla de vuelta la pondría otra vez en pantalla con la plata ya
      cobrada, y el cajero la cobraría dos veces.
    · Ya no está en el servidor, o ya subió lo nuestro → se borra.
*/
export function conciliarCola(
  enServidor: { id: string }[],
  locales: { id: string; estado: string }[],
  lotesPendientes: Set<string>,
): { idsAGuardar: Set<string>; aBorrar: string[] } {
  const idsServidor = new Set(enServidor.map((v) => v.id))
  const cobradasAcá = new Set(locales.filter((v) => v.estado === 'cobrada').map((v) => v.id))

  const idsAGuardar = new Set(enServidor.filter((v) => !cobradasAcá.has(v.id)).map((v) => v.id))

  const aBorrar = locales
    .filter((v) => {
      // Cobrada acá: sólo se va cuando su lote terminó de subir.
      if (cobradasAcá.has(v.id)) return !lotesPendientes.has(v.id)
      // El resto: se va si el servidor ya no la tiene en cola.
      return !idsServidor.has(v.id)
    })
    .map((v) => v.id)

  return { idsAGuardar, aBorrar }
}

async function bajarColaCaja() {
  const { data, error } = await supabase
    .from('venta')
    .select(
      'id, codigo, estado, cliente_id, vendedor_id, total, descuento_total, lista_precio_id, recargo_porcentaje, ' +
        'medio_pago_previsto_id, cuotas_previstas, observaciones, ocurrido_en, enviada_caja_en, actualizado_en',
    )
    .eq('estado', 'en_caja')
    .order('enviada_caja_en')
    .limit(200)

  if (error) throw new Error(`cola de caja: ${error.message}`)
  const enServidor = (data ?? []) as unknown as VentaLocal[]

  const locales = await db.venta.toArray()
  const lotesPendientes = new Set(
    (await db.outbox.toArray()).map((o) => o.lote),
  )

  const { idsAGuardar, aBorrar } = conciliarCola(enServidor, locales, lotesPendientes)

  const aGuardar = enServidor.filter((v) => idsAGuardar.has(v.id))
  if (aGuardar.length) {
    await db.venta.bulkPut(await Promise.all(aGuardar.map(sellarVenta)))
  }

  if (aBorrar.length) {
    await db.venta.bulkDelete(aBorrar)
    await db.venta_linea.where('venta_id').anyOf(aBorrar).delete()
  }

  // Las líneas de lo que quedó en cola. Se piden sólo para las ventas
  // que todavía no las tienen: no cambian una vez enviada la venta,
  // salvo por el precio, que se recalcula al aplicar la lista.
  const vigentes = aGuardar.map((v) => v.id)
  let bajadas: { id: string; actualizado_en?: string }[] = []
  if (vigentes.length) {
    const { data: lineas, error: errorLineas } = await supabase
      .from('venta_linea')
      .select(
        'id, venta_id, orden, producto_id, codigo_producto, descripcion, cantidad, ' +
          'precio_original, precio_acordado, precio_unitario, motivo_modificacion, ' +
          'alicuota_iva_id, condicion_iva, concepto, actualizado_en',
      )
      .in('venta_id', vigentes)

    if (errorLineas) throw new Error(`líneas de la cola: ${errorLineas.message}`)
    if (lineas?.length) {
      bajadas = lineas as unknown as import('@/lib/local/db').VentaLineaLocal[]
      await db.venta_linea.bulkPut(bajadas as import('@/lib/local/db').VentaLineaLocal[])
    }
  }

  return { ventas: enServidor, lineas: bajadas }
}

/*
  Cuando una tabla empieza a bajar columnas nuevas, hay que volver a
  bajarla entera.

  El cursor guarda hasta qué fecha se bajó, no qué columnas. Una
  terminal que ya sincronizó los clientes no los vuelve a pedir nunca
  —salvo los que cambien—, así que los campos nuevos quedarían vacíos
  para siempre en las filas viejas. Y se notaría tarde y feo: una
  factura emitida sin internet, sin domicilio ni tipo de documento del
  cliente, ya entregada.

  Por eso cada cambio de columnas sube este número y borra el cursor de
  las tablas afectadas, que es una bajada completa más y nada más.

  2 — 18/09: el cliente suma tipo de documento, domicilio y la
      exclusión de percepción, para poder facturar sin conexión.
  3 — 09/10: el producto suma de qué envase sale y cuántas trae (la
      caja y la suelta, 0.14.0, que se olvidó de subir este número), y
      el aviso de stock suma `eliminado_en`. Los avisos además se
      vacían antes de bajarlos: hasta hoy quitar uno lo borraba, y lo
      borrado nunca llegó a las PC.
  4 — 22/10: no cambian las columnas, cambia cómo se baja. Hasta la
      0.17.0 las filas que cambiaban en el mismo instante podían quedar
      afuera (ver recorrerPorFecha), y a las PC les faltaban productos
      del sistema anterior. Se vuelve a bajar todo lo que viene por cursor.
  5 — 29/10: el saldo de cuenta corriente suma los cargos impagos, para
      que la caja frene sin conexión al que debe vencido.
  6 — 05/11: el producto suma «precio en cada venta», y unos 90
      productos pasan a vender por kilo o por litro. Las dos cosas las
      tiene que saber el mostrador sin internet.
*/
const VERSION_BAJADA = 7
const TABLAS_DE_LA_VERSION_2 = ['cliente']
const TABLAS_DE_LA_VERSION_3 = ['producto', 'umbral']
const TABLAS_DE_LA_VERSION_4 = [...MAESTROS.map((m) => m.tabla), ...REFERENCIAS.map((r) => `referencia:${r}`)]
const TABLAS_DE_LA_VERSION_5 = ['saldo_cuenta_corriente']
const TABLAS_DE_LA_VERSION_6 = ['producto']
// 15/12: las categorías traen su madre (subcategorías).
const TABLAS_DE_LA_VERSION_7 = ['referencia:categoria']

/**
  Hasta la 0.39.0 la PC bajaba el costo de cada producto. Se borra acá mismo,
  sin esperar al servidor, y en cada arranque: una pestaña que quedó con la
  versión anterior lo puede volver a guardar.
*/
export async function borrarCostosGuardados(): Promise<number> {
  return db.producto
    .filter((p) => 'costo' in p || 'margen_sobre_costo' in p)
    .modify((p) => {
      const viejo = p as { costo?: unknown; margen_sobre_costo?: unknown }
      delete viejo.costo
      delete viejo.margen_sobre_costo
    })
}

async function rebajarLoQueCambio() {
  const marca = await db.cursor.get('version_bajada')
  const guardada = Number(marca?.cursor ?? 1)
  if (guardada >= VERSION_BAJADA) return

  if (guardada < 2) await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_2)
  if (guardada < 3) {
    await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_3)
    await db.umbral.clear()
  }
  if (guardada < 4) await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_4)
  if (guardada < 5) await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_5)
  if (guardada < 6) await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_6)
  if (guardada < 7) await db.cursor.bulkDelete(TABLAS_DE_LA_VERSION_7)

  await db.cursor.put({
    tabla: 'version_bajada',
    cursor: String(VERSION_BAJADA),
    sincronizado_en: new Date().toISOString(),
  })
}

/*
  ─────────────────────────────────────────────────────────────
  Empezar de nuevo, cuando el servidor lo pide

  La copia local baja lo que cambió, no lo que se borró. Para el día que
  se limpian los datos de prueba —y cualquier otra limpieza de fondo—,
  el servidor guarda un número en `copia_local.generacion`. Cuando no
  coincide con el de esta PC, se vacía todo lo que vino del servidor y
  se vuelve a bajar entero: los productos y clientes borrados dejan de
  aparecer en el mostrador sin internet.

  Nunca con algo por subir: lo que esta PC hizo sin conexión manda. Si
  la cola de subida no está vacía, se espera a la vuelta siguiente.
  ─────────────────────────────────────────────────────────────
*/
export const TABLAS_DEL_SERVIDOR = [
  'producto', 'codigo_barra', 'saldo', 'umbral', 'cliente', 'lista_precio', 'medio_pago', 'cuota',
  'configuracion', 'referencia', 'saldo_cuenta_corriente', 'venta', 'venta_linea', 'no_fiscal',
  'no_fiscal_linea', 'punto_venta', 'caea', 'secuencia', 'comprobante', 'comprobante_alicuota',
  'comprobante_tributo',
] as const

/** Lo que se hace con la copia local según la generación del servidor y la de esta PC. */
export function queHacerConLaGeneracion(
  servidor: string,
  local: string,
  pendientes: number,
): 'nada' | 'esperar' | 'empezar_de_nuevo' {
  if (servidor === local) return 'nada'
  return pendientes > 0 ? 'esperar' : 'empezar_de_nuevo'
}

async function preguntarLaGeneracion() {
  const { data, error } = await supabase
    .from('configuracion')
    .select('valor')
    .eq('clave', 'copia_local.generacion')
    .maybeSingle()
  if (error) throw new Error(`generación de la copia local: ${error.message}`)
  return data ? String(data.valor) : '0'
}

/** Devuelve si vació la copia local. */
async function empezarDeNuevoSiHaceFalta(deLasNovedades?: string) {
  const servidor = deLasNovedades ?? (await preguntarLaGeneracion())
  const local = (await db.cursor.get('generacion'))?.cursor ?? '0'
  if (queHacerConLaGeneracion(servidor, local, await db.outbox.count()) !== 'empezar_de_nuevo') return false

  await db.transaction('rw', [db.cursor, ...TABLAS_DEL_SERVIDOR.map((t) => db.table(t))], async () => {
    for (const t of TABLAS_DEL_SERVIDOR) await db.table(t).clear()
    // Se olvidan todos los cursores menos la versión de columnas: lo que
    // sigue es una bajada completa.
    const cursores = (await db.cursor.toArray()).map((c) => c.tabla).filter((t) => t !== 'version_bajada')
    await db.cursor.bulkDelete(cursores)
    await db.cursor.put({ tabla: 'generacion', cursor: servidor, sincronizado_en: new Date().toISOString() })
  })
  return true
}

/*
  Una sola pregunta por vuelta: qué cambió desde los cursores de esta PC.
  Si falla, se devuelve nulo y la vuelta baja todo como antes.
*/
async function preguntarQueCambio(prefijo?: string | null): Promise<Novedades | null> {
  const cursores: Record<string, string> = {}
  for (const def of MAESTROS) cursores[def.origen] = await leerCursor(def.tabla)
  for (const tipo of REFERENCIAS) cursores[tipo] = await leerCursor(`referencia:${tipo}`)

  const { data, error } = await supabase.rpc('que_cambio', { p_cursores: cursores, p_prefijo: prefijo ?? null })
  return error ? null : leerNovedades(data)
}

/** Las tablas por las que se pregunta. Una prueba las compara con las de la función. */
export const ORIGENES_QUE_SE_PREGUNTAN = [...MAESTROS.map((m) => m.origen), ...REFERENCIAS]

let catalogosBajadosEn = 0

async function bajarCatalogosSiToca(aLaFuerza: boolean) {
  // Sin la marca, la copia local es nueva: se piden aunque se hayan bajado recién.
  const marca = await db.cursor.get('catalogos_fiscales')
  if (!aLaFuerza && marca && !tocanLosCatalogos(catalogosBajadosEn, Date.now())) return 0
  const total = await bajarCatalogosFiscales()
  catalogosBajadosEn = Date.now()
  await guardarCursor('catalogos_fiscales', String(total))
  return total
}

/** La cola de esta PC, leída de una vez para comparar y marcar sobre lo mismo. */
async function leerColaLocal(huella: string) {
  const [ventas, lineas, subida] = await Promise.all([
    db.venta.toArray(),
    db.venta_linea.toArray(),
    db.outbox.toArray(),
  ])
  return { ventas, marca: marcaDeLaCola(huella, ventas, lineas, new Set(subida.map((o) => o.lote))) }
}

/*
  La cola se vuelve a bajar si cambió en el servidor o en esta PC. La
  marca se guarda después de bajar, y sólo si lo bajado es lo que
  describía la respuesta (quedoComoSeDescribio): si la bajada se corta o
  algo se movió en el medio, la próxima vuelta la baja de nuevo.
*/
async function bajarColaSiCambio(novedades: Novedades | null) {
  if (novedades) {
    const guardada = (await db.cursor.get('cola_caja'))?.cursor
    if (guardada === (await leerColaLocal(novedades.cola)).marca) return 0
  }
  const bajada = await bajarColaCaja()
  const local = novedades ? await leerColaLocal(novedades.cola) : null
  if (novedades && local && quedoComoSeDescribio(novedades.cola, bajada, local.ventas)) {
    await guardarCursor('cola_caja', local.marca)
  } else {
    await db.cursor.delete('cola_caja')
  }
  return bajada.ventas.length
}

export async function bajarCambios(prefijoTerminal?: string | null) {
  let total = 0
  await rebajarLoQueCambio()
  let novedades = await preguntarQueCambio(prefijoTerminal)
  // Recién vaciada la copia, lo que se preguntó ya no vale: se baja todo.
  if (await empezarDeNuevoSiHaceFalta(novedades?.generacion)) novedades = null

  for (const def of MAESTROS) {
    if (hayQueBajar(novedades, def.origen)) total += await bajarTabla(def)
  }
  total += await bajarReferencias(REFERENCIAS.filter((tipo) => hayQueBajar(novedades, tipo)))
  total += await bajarCatalogosSiToca(!novedades)
  total += await bajarColaSiCambio(novedades)
  return { total, novedades }
}

/*
  ─────────────────────────────────────────────────────────────
  Subida
  ─────────────────────────────────────────────────────────────
*/

/*
  Aviso de que entró algo a la cola.

  Lo escucha la entrega a la caja: una venta que el vendedor acaba de
  mandar no puede esperar al envío de cada minuto con el cliente
  parado frente a la caja.
*/
export const avisosDeLaCola = new EventTarget()

export async function encolar(
  lote: string,
  operaciones: Omit<OperacionAbierta, 'id' | 'lote' | 'orden' | 'creado_en' | 'intentos' | 'ultimo_error' | 'estado'>[],
) {
  const ahora = new Date().toISOString()

  // Cifrado primero, y recién después se toca la base.
  const selladas = await Promise.all(
    operaciones.map(async (op) => ({ ...op, datos: await cifrarObjeto(op.datos) })),
  )

  /*
    El orden sigue donde quedó el lote, no vuelve a cero.

    Un lote puede llenarse en varias tandas: la caja corrige la venta, y
    después la cobra. Si cada llamada empezara a numerar de cero, las dos
    tandas tendrían un `orden` 0 y el orden de subida dependería de que
    `sort` sea estable y de que la consulta viniera ordenada por fecha.
    Funciona hoy, pero por dos casualidades encadenadas.

    Y el orden acá no es un detalle: subir el cobro antes que la
    corrección haría que el servidor cobre la venta vieja.
  */
  const previas = await db.outbox.where('lote').equals(lote).toArray()
  const desde = previas.length ? Math.max(...previas.map((o) => o.orden)) + 1 : 0

  await db.outbox.bulkAdd(
    selladas.map((op, i) => ({
      ...op,
      id: crypto.randomUUID(),
      lote,
      orden: desde + i,
      creado_en: ahora,
      intentos: 0,
      ultimo_error: null,
      estado: 'pendiente' as const,
    })),
  )
  avisosDeLaCola.dispatchEvent(new Event('encolada'))
}

async function enviarOperacion(op: OperacionPendiente, detras: OperacionPendiente[]) {
  const datos = await descifrarObjeto(op.datos)

  if (op.tipo === 'rpc') {
    const { error } = await supabase.rpc(op.tabla, datos)
    if (error) {
      if (await yaHabiaLlegado(op, datos, detras)) return
      throw new Error(error.message)
    }

    /*
      Una factura emitida durante un corte deja de estar "esperando
      subir" recién cuando el servidor la acepta. Se anota en la copia
      local para que la pantalla lo muestre sin tener que adivinarlo
      mirando la cola, que viaja cifrada.
    */
    if (op.tabla === 'registrar_comprobante_caea') {
      const id = (datos as { p_datos?: { id?: string } }).p_datos?.id
      if (id) {
        const guardado = await db.comprobante.get(id)
        if (guardado) await db.comprobante.put({ ...guardado, subido_en: new Date().toISOString() })
      }
    }
    return
  }

  const { error } = await supabase.from(op.tabla).insert(datos)
  if (!error) return

  // 23505 es clave duplicada: el registro ya había llegado en un intento
  // anterior que no alcanzamos a confirmar. Es exactamente el caso que
  // los id generados en la terminal vienen a resolver.
  if (error.code === '23505') return
  if (await yaHabiaLlegado(op, datos, detras)) return

  throw new Error(error.message)
}

/*
  Lo que rebota porque la venta ya está cobrada, y no hace falta que entre.

  Una venta que pasó por la caja la suben las dos computadoras. La que
  llega segunda encuentra la venta cerrada, y la base le rechaza hasta lo
  que ya tiene, antes de ver que es lo mismo.

  · Los renglones y la lista de precios son de antes del cobro: con la
    venta cobrada ya no pueden cambiar nada.
  · Una corrección de la caja se suelta sólo si detrás viene su cobro.
  · Un pago se suelta sólo si ese mismo ya está. Es lo que delata que a
    la venta la cobraron dos veces: ahí sigue el aviso.

  Lo mismo con una venta ANULADA (15/12): sus renglones y su lista de
  precios ya no pueden cambiar nada, porque la venta no se va a cobrar.
  Caja 2 reintentó cada minuto, durante cuatro días, la lista de una
  venta que se anuló un minuto después de crearla. Una corrección o un
  pago de una anulada no se sueltan: ahí hay algo que alguien tiene que
  mirar.

  Sin respuesta del servidor no se da nada por llegado.
*/
async function yaHabiaLlegado(
  op: OperacionPendiente,
  datos: Record<string, unknown>,
  detras: OperacionPendiente[],
) {
  if (op.tipo === 'insert' && op.tabla === 'venta_pago') {
    const { data } = await supabase.from('venta_pago').select('id').eq('id', String(datos.id)).maybeSingle()
    return !!data
  }

  const esRenglon = op.tipo === 'insert' && op.tabla === 'venta_linea'
  const esLista = op.tipo === 'rpc' && op.tabla === 'aplicar_lista_a_venta'
  const esCorreccion =
    op.tipo === 'rpc' &&
    op.tabla === 'editar_venta_en_caja' &&
    detras.some((o) => o.tipo === 'rpc' && o.tabla === 'cobrar_venta')
  if (!esRenglon && !esLista && !esCorreccion) return false

  const { data } = await supabase
    .from('venta')
    .select('estado')
    .eq('id', String(esRenglon ? datos.venta_id : datos.p_venta_id))
    .maybeSingle()
  if (data?.estado === 'cobrada') return true
  return data?.estado === 'anulada' && (esRenglon || esLista)
}

/*
  `trabada`: qué operación no pudo subir y qué dijo el servidor, la
  primera de la vuelta. Va a la bitácora del servidor con el «parcial»:
  hasta el 04/12 el parcial llegaba sin mensaje, y una operación de Caja
  1 rechazada cada minuto durante tres horas no se veía desde ningún lado.
*/
type Subida = { enviadas: number; fallidas: number; trabada?: string }

let subiendo: Promise<Subida> | null = null
let siguiente: Promise<Subida> | null = null

/*
  Una sola subida a la vez en el programa de cada computadora.

  La piden varios a la vez: quien vende, quien cobra y el ciclo de cada
  minuto. Dos recorriendo la cola juntas mandan cada operación dos veces,
  y la segunda de un cobro vuelve rechazada porque la venta ya está
  cobrada (pasó en el local el 26/11).

  Quien llega con una subida en curso espera a la que viene después, que
  es una para todos los que están esperando: la que está corriendo ya
  leyó la cola y puede no incluir lo recién encolado.
*/
export function subirPendientes(): Promise<Subida> {
  if (siguiente) return siguiente

  if (!subiendo) {
    subiendo = subirLaCola().finally(() => {
      subiendo = null
    })
    return subiendo
  }

  siguiente = subiendo
    .catch(() => {})
    .then(() => {
      siguiente = null
      return subirPendientes()
    })
  return siguiente
}

async function subirLaCola(): Promise<Subida> {
  const pendientes = await db.outbox
    .where('estado')
    .anyOf('pendiente', 'error')
    .sortBy('creado_en')

  if (!pendientes.length) return { enviadas: 0, fallidas: 0 }

  // Se agrupan por lote y se respeta el orden: la cabecera de una venta
  // tiene que entrar antes que sus líneas.
  const lotes = new Map<string, OperacionPendiente[]>()
  for (const op of pendientes) {
    if (!lotes.has(op.lote)) lotes.set(op.lote, [])
    lotes.get(op.lote)!.push(op)
  }

  let enviadas = 0
  let fallidas = 0
  let trabada: string | undefined

  for (const [, operaciones] of lotes) {
    operaciones.sort((a, b) => a.orden - b.orden)
    for (const [i, op] of operaciones.entries()) {
      try {
        await db.outbox.update(op.id, { estado: 'enviando' })
        await enviarOperacion(op, operaciones.slice(i + 1))
        /*
          Se borra la que entró y se marca la que sigue en un mismo paso.
          Si quedara un instante sin ninguna «enviando», la entrega a la
          caja se llevaría el resto de una venta que está subiendo.
        */
        const sigue = operaciones[i + 1]
        await db.transaction('rw', db.outbox, async () => {
          await db.outbox.delete(op.id)
          if (sigue) await db.outbox.update(sigue.id, { estado: 'enviando' })
        })
        enviadas++
      } catch (e) {
        /*
          Sin llave no se puede leer ninguna: marcar cada venta como
          fallida sumaría intentos y mensajes que no dicen qué pasa. Se
          devuelve como estaba y se para la subida entera, para que la
          pantalla muestre el problema de verdad.
        */
        if (e instanceof BaseLocalBloqueada) {
          await db.outbox.update(op.id, { estado: op.estado })
          throw e
        }
        const mensaje = e instanceof Error ? e.message : String(e)
        await db.outbox.update(op.id, {
          estado: 'error',
          intentos: op.intentos + 1,
          ultimo_error: mensaje,
        })
        fallidas++
        trabada ??= `${op.tabla}: ${mensaje}`
        // Si falla una operación del lote, las siguientes dependen de
        // ella. Se corta y se reintenta entero la próxima vez.
        break
      }
    }
  }

  return { enviadas, fallidas, trabada }
}

/*
  Rescata operaciones huérfanas.

  Si la página se recarga —o se corta la luz— mientras una operación
  estaba en vuelo, queda marcada "enviando" y nadie la vuelve a mirar:
  el reintento sólo busca pendientes y con error. Quedaría una venta
  guardada que jamás sube, sin aparecer en ningún contador.

  Reenviar es seguro: el id lo generó la terminal, así que si el
  servidor ya la tenía responde con clave duplicada y se descarta.
*/
export async function recuperarHuerfanas() {
  const huerfanas = await db.outbox.where('estado').equals('enviando').toArray()
  if (!huerfanas.length) return 0
  await db.outbox.bulkPut(huerfanas.map((o) => ({ ...o, estado: 'pendiente' as const })))
  return huerfanas.length
}

/*
  Cuántas cosas faltan enviar, contadas como las ve la gente: una venta
  con sus renglones y su cobro es una sola, no cinco operaciones.
*/
export async function pendientes() {
  const ops = await db.outbox.where('estado').anyOf('pendiente', 'error', 'enviando').toArray()
  return new Set(ops.map((o) => o.lote)).size
}

export async function listarPendientes() {
  return db.outbox.orderBy('creado_en').toArray()
}

export async function conError() {
  return db.outbox.where('estado').equals('error').toArray()
}

export async function descartarOperacion(id: string) {
  await db.outbox.delete(id)
}

/** Descarta todo lo que faltaba enviar de una venta o un papel. */
export async function descartarLote(lote: string) {
  await db.outbox.where('lote').equals(lote).delete()
}

/*
  Alinea el contador de numeración con el servidor.

  Una terminal recién configurada arrancaría en uno y chocaría con toda
  la numeración anterior. Se consulta el mayor número ya emitido con ese
  prefijo y se sube el contador local si hace falta.
*/
async function ultimoCodigoDeVenta(prefijo: string) {
  const { data } = await supabase
    .from('venta')
    .select('codigo')
    .like('codigo', `${prefijo}-%`)
    .order('codigo', { ascending: false })
    .limit(1)
  return data?.[0]?.codigo as string | undefined
}

async function alinearNumeracion(prefijo: string, novedades: Novedades | null) {
  const { alinearContador } = await import('@/lib/local/consultas')
  const ultimo = novedades ? novedades.venta : await ultimoCodigoDeVenta(prefijo)
  if (!ultimo) return
  await alinearContador(prefijo, Number(String(ultimo).split('-').pop()) || 0)
}

/*
  Y lo mismo para los comprobantes que numera Gross.

  Una terminal reinstalada perdió su contador y volvería a empezar en
  uno. El número ya está impreso en papeles que están en la calle, así
  que no se puede repetir: se le pregunta al servidor cuál es el mayor
  de esa serie y se sube el contador local si hace falta.
*/
async function ultimoNumeroNoFiscal(tipo: string, prefijo: string) {
  const { data } = await supabase
    .from('comprobante_no_fiscal')
    .select('numero')
    .eq('tipo_clave', tipo)
    .ilike('serie', prefijo)
    .order('numero', { ascending: false })
    .limit(1)
  return Number(data?.[0]?.numero ?? 0)
}

async function alinearNumeracionNoFiscal(prefijo: string, novedades: Novedades | null) {
  const { alinearNumeroNoFiscal } = await import('@/lib/local/consultas')

  for (const tipo of ['presupuesto', 'remito', 'comprobante_interno', 'comprobante_entrega']) {
    const ultimo = novedades ? Number(novedades.noFiscal[tipo] ?? 0) : await ultimoNumeroNoFiscal(tipo, prefijo)
    if (ultimo > 0) await alinearNumeroNoFiscal(tipo, prefijo, ultimo)
  }
}

export async function sincronizar(prefijoTerminal?: string | null) {
  const inicio = performance.now()
  const subida = await subirPendientes()
  const { total: bajados, novedades } = await bajarCambios(prefijoTerminal)
  if (prefijoTerminal) {
    await alinearNumeracion(prefijoTerminal, novedades)
    await alinearNumeracionNoFiscal(prefijoTerminal, novedades)
  }
  return {
    ...subida,
    bajados,
    duracion: Math.round(performance.now() - inicio),
  }
}
