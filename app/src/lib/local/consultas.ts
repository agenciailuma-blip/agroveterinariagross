import { db, normalizar } from '@/lib/local/db'
import { MAXIMO_RESULTADOS, ordenarPorParecido, palabrasDeBusqueda } from '@/lib/busquedaProductos'
import type { ClienteLocal, UmbralLocal } from '@/lib/local/db'
import { abrirCliente } from '@/lib/local/cifrado'
import type { EstadoStock } from '@/lib/tipos'
import type { ClienteVenta, ProductoVenta } from '@/lib/api/ventas'
import type { ListaPrecio, MedioPago } from '@/lib/api/precios'
import { disponibleAbriendo } from '@/lib/envases'

/*
  Consultas contra la base local.

  Devuelven exactamente la misma forma que las del servidor, así las
  pantallas no tienen que saber de dónde salieron los datos. Esa es la
  regla: el modo sin conexión no puede ser una versión distinta de la
  aplicación, tiene que ser la misma con otra fuente.
*/

export async function valorConfig(clave: string, defecto: number) {
  const c = await db.configuracion.get(clave)
  const v = c?.valor
  return typeof v === 'number' ? v : Number(v ?? defecto) || defecto
}

/** Un valor de la configuración que es una lista de textos. */
export async function listaConfig(clave: string, defecto: string[]): Promise<string[]> {
  const v = (await db.configuracion.get(clave))?.valor
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim() !== '') : defecto
}

/*
  Resuelve el estado de stock igual que la vista del servidor: gana el
  umbral del producto, después el de la categoría, después el general.
  Está duplicado a propósito y hay que mantener los dos lados iguales;
  la versión del servidor es la que manda.
*/
type Umbrales = {
  lista: UmbralLocal[]
  bajo: number
  critico: number
  /** La madre de cada categoría que es subcategoría. */
  madres?: Map<string, string>
}

/** Los umbrales y los valores generales, leídos una vez para toda una lista de resultados. */
async function leerUmbrales(): Promise<Umbrales> {
  // Un aviso quitado no cuenta, igual que en vista_stock.
  const [lista, bajo, critico, categorias] = await Promise.all([
    db.umbral.toArray().then((us) => us.filter((u) => !u.eliminado_en)),
    valorConfig('stock.umbral_bajo_general', 10),
    valorConfig('stock.umbral_critico_general', 3),
    db.referencia.where('tipo').equals('categoria').toArray(),
  ])
  const madres = new Map<string, string>()
  for (const c of categorias) if (c.padre_id) madres.set(c.id, c.padre_id)
  return { lista, bajo, critico, madres }
}

/*
  El aviso de la categoría o, si no tiene, el de la más cercana hacia
  arriba: «Alimento seco» sin aviso usa el de «Alimentos». Igual que
  `aviso_de_categoria` en vista_stock.
*/
export function avisoDeCategoria(
  categoriaId: string | null,
  umbrales: UmbralLocal[],
  madres: Map<string, string> = new Map(),
): UmbralLocal | undefined {
  let actual = categoriaId
  for (let nivel = 0; actual && nivel <= 10; nivel++) {
    const propio = umbrales.find((u) => u.ambito === 'categoria' && u.categoria_id === actual)
    if (propio) return propio
    actual = madres.get(actual) ?? null
  }
  return undefined
}

export async function estadoDeStock(
  cantidad: number,
  productoId: string,
  categoriaId: string | null,
  leidos?: Umbrales,
): Promise<EstadoStock> {
  if (cantidad < 0) return 'sobrevendido'

  const { lista: umbrales, bajo: bajoGeneral, critico: criticoGeneral, madres } = leidos ?? (await leerUmbrales())
  const porProducto = umbrales.find((u) => u.ambito === 'producto' && u.producto_id === productoId)
  const porCategoria = avisoDeCategoria(categoriaId, umbrales, madres)

  const bajo = porProducto?.bajo ?? porCategoria?.bajo ?? bajoGeneral
  const critico = porProducto?.critico ?? porCategoria?.critico ?? criticoGeneral

  if (cantidad <= critico) return 'critico'
  if (cantidad <= bajo) return 'bajo'
  return 'ok'
}

export async function hayDatosLocales() {
  return (await db.producto.count()) > 0
}

export async function buscarProductosLocal(texto: string, maximo = MAXIMO_RESULTADOS): Promise<ProductoVenta[]> {
  const limpio = texto.trim()
  if (!limpio) return []

  // El código de barra exacto gana siempre: un escaneo no puede
  // devolver una lista para elegir.
  const barra = await db.codigo_barra.where('codigo').equals(limpio).first()
  let productos = barra
    ? [await db.producto.get(barra.producto_id)].filter(Boolean)
    : undefined

  if (!productos) {
    // Por palabras, en cualquier orden, y ordenado por parecido antes de
    // cortar (ver lib/busquedaProductos.ts). Con ~2.300 productos recorrer
    // todo y filtrar en memoria tarda unos pocos milisegundos.
    const palabras = palabrasDeBusqueda(limpio)
    const candidatos = await db.producto
      .filter((p) => !p.eliminado_en && p.activo && palabras.every((w) => p.busqueda.includes(w)))
      .toArray()
    productos = ordenarPorParecido(candidatos, limpio, (p) => ({
      busqueda: p.busqueda,
      codigo: p.codigo ?? '',
      nombre: p.nombre_interno ?? '',
    }), maximo)
  }

  const [saldos, umbrales] = await Promise.all([db.saldo.bulkGet(productos.map((p) => p!.id)), leerUmbrales()])

  return Promise.all(
    productos.map(async (p, i) => {
      const sueltas = Number(saldos[i]?.cantidad ?? 0)
      // Una suelta se vende aunque no queden sueltas, si hay una caja para abrir.
      const cantidad = p!.envase_id ? await disponibleLocal(p!.id) : sueltas
      return {
        producto_id: p!.id,
        codigo: p!.codigo,
        nombre_interno: p!.nombre_interno,
        precio_venta: Number(p!.precio_venta),
        unidad_medida: p!.unidad_medida,
        alicuota_iva_id: p!.alicuota_iva_id,
        condicion_iva: p!.condicion_iva as ProductoVenta['condicion_iva'],
        cantidad,
        ...(p!.envase_id ? { sueltas } : {}),
        precio_en_cada_venta: p!.precio_en_cada_venta === true,
        estado: await estadoDeStock(cantidad, p!.id, p!.categoria_id, umbrales),
      }
    }),
  )
}

/*
  Lo mismo que `app.disponible_abriendo` en el servidor, contra la copia
  local: las sueltas más lo que traen los envases enteros de arriba. El
  total, no el del depósito: la copia local tiene el total (ver AHORA,
  «Lo que sigue», punto 10).

  Un envase dado de baja no se abre, igual que en la base. Y la vuelta
  tiene tope: la base no deja armar una cadena que dé vueltas, pero una
  copia local a medio sincronizar no puede colgar el mostrador.
*/
async function disponibleLocal(productoId: string, vueltas = 0): Promise<number> {
  const sueltas = Number((await db.saldo.get(productoId))?.cantidad ?? 0)
  const p = await db.producto.get(productoId)
  if (!p?.envase_id || !p.cantidad_por_envase || vueltas > 4) return sueltas
  const envase = await db.producto.get(p.envase_id)
  if (!envase || envase.eliminado_en) return sueltas
  return disponibleAbriendo(sueltas, Number(p.cantidad_por_envase), await disponibleLocal(envase.id, vueltas + 1))
}

/*
  Los clientes, ya abiertos, guardados en memoria mientras no cambien.

  El nombre está cifrado, así que buscar exige abrir la lista. Hacerlo en
  cada tecla sería abrir miles de nombres por letra; se abre una vez y se
  vuelve a abrir sólo si la tabla cambió.

  Cómo se sabe si cambió sin abrir nada: cuántos clientes hay y cuál es la
  última fecha de actualización. La sincronización trae cada cambio con
  su fecha nueva, así que cualquier alta, baja o edición mueve alguno de
  los dos.
*/
let clientesAbiertos: { huella: string; filas: ClienteLocal[] } | null = null

async function clientesEnMemoria(): Promise<ClienteLocal[]> {
  const [cuantos, ultimo] = await Promise.all([
    db.cliente.count(),
    db.cliente.orderBy('actualizado_en').last(),
  ])
  const huella = `${cuantos}|${ultimo?.actualizado_en ?? ''}`
  if (clientesAbiertos?.huella === huella) return clientesAbiertos.filas

  const guardados = await db.cliente.toArray()
  const filas = await Promise.all(guardados.map(abrirCliente))
  clientesAbiertos = { huella, filas }
  return filas
}

export async function buscarClientesLocal(texto: string): Promise<ClienteVenta[]> {
  const patron = normalizar(texto.trim())
  const filas = (await clientesEnMemoria())
    .filter((c) => !c.eliminado_en && c.activo && (!patron || c.busqueda.includes(patron)))
    .slice(0, 15)

  return filas.map((c) => ({
    id: c.id,
    codigo: c.codigo,
    nombre: c.nombre,
    numero_documento: c.numero_documento,
    tipo_documento_id: c.tipo_documento_id ?? null,
    condicion_iva_id: c.condicion_iva_id,
    descuento_porcentaje: Number(c.descuento_porcentaje),
    cuenta_corriente: c.cuenta_corriente,
    precio_a_convenir: c.precio_a_convenir ?? false,
    limite_credito: c.limite_credito != null ? Number(c.limite_credito) : null,
  }))
}

export async function consumidorFinalLocal(): Promise<ClienteVenta | null> {
  const guardado = await db.cliente.where('codigo').equals('CF').first()
  if (!guardado) return null
  const c = await abrirCliente(guardado)
  return {
    id: c.id,
    codigo: c.codigo,
    nombre: c.nombre,
    numero_documento: c.numero_documento,
    tipo_documento_id: c.tipo_documento_id ?? null,
    condicion_iva_id: c.condicion_iva_id,
    descuento_porcentaje: Number(c.descuento_porcentaje),
    cuenta_corriente: c.cuenta_corriente,
    limite_credito: c.limite_credito != null ? Number(c.limite_credito) : null,
  }
}

export async function preciosLocal(): Promise<{ listas: ListaPrecio[]; medios: MedioPago[] }> {
  const [listas, medios, cuotas] = await Promise.all([
    db.lista_precio.filter((l) => !l.eliminado_en).toArray(),
    db.medio_pago.filter((m) => !m.eliminado_en).sortBy('orden'),
    db.cuota.toArray(),
  ])

  return {
    listas: listas.map((l) => ({
      id: l.id,
      nombre: l.nombre,
      descripcion: null,
      ajuste_porcentaje: Number(l.ajuste_porcentaje),
      es_predeterminada: l.es_predeterminada,
      orden: 0,
      activo: l.activo,
    })),
    medios: medios.map((m) => ({
      id: m.id,
      nombre: m.nombre,
      tipo: m.tipo,
      lista_precio_id: m.lista_precio_id,
      admite_cuotas: m.admite_cuotas,
      cuotas_maximas: m.cuotas_maximas,
      afecta_caja: m.afecta_caja,
      orden: m.orden,
      activo: m.activo,
      medio_pago_cuota: cuotas
        .filter((c) => c.medio_pago_id === m.id)
        .map((c) => ({
          medio_pago_id: c.medio_pago_id,
          cuotas: c.cuotas,
          recargo_porcentaje: Number(c.recargo_porcentaje),
          activo: c.activo,
        }))
        .sort((a, b) => a.cuotas - b.cuotas),
    })),
  }
}

/*
  Numeración de la venta sin conexión.

  Cada terminal tiene su prefijo, así que puede numerar sola sin
  coordinar con nadie. Pero el número tiene que quedar RESERVADO antes
  de usarse, en una sola operación indivisible.

  La versión anterior lo deducía mirando la bandeja de salida y lo
  guardaba después de encolar. Eso tenía un agujero real: si la venta
  subía y se borraba de la cola antes de ese guardado, el contador
  volvía a cero y la siguiente venta repetía un número ya existente.
  El servidor la rechazaba por número duplicado, sus líneas quedaban
  apuntando a una venta inexistente, y el lote entero se trababa.

  Reservar primero e incrementar en la misma transacción no deja esa
  ventana. Si después la venta se descarta, se pierde un número — que
  es infinitamente más barato que repetirlo.
*/
export async function reservarCodigoVenta(prefijo: string) {
  return db.transaction('rw', db.contador, async () => {
    const clave = `venta:${prefijo}`
    const actual = (await db.contador.get(clave))?.valor ?? 0
    const siguiente = actual + 1
    await db.contador.put({
      clave,
      valor: siguiente,
      actualizado_en: new Date().toISOString(),
    })
    return `${prefijo}-${String(siguiente).padStart(6, '0')}`
  })
}

/*
  Alinea el contador con lo que ya existe en el servidor.

  Hace falta para una terminal recién configurada, que si no arrancaría
  en uno y chocaría con toda la numeración anterior. Sólo sube el
  contador, nunca lo baja: si local está más adelante es porque hay
  ventas sin subir todavía.
*/
export async function alinearContador(prefijo: string, ultimoServidor: number) {
  const clave = `venta:${prefijo}`
  await db.transaction('rw', db.contador, async () => {
    const actual = (await db.contador.get(clave))?.valor ?? 0
    if (ultimoServidor > actual) {
      await db.contador.put({
        clave,
        valor: ultimoServidor,
        actualizado_en: new Date().toISOString(),
      })
    }
  })
}

/*
  El número del presupuesto, el remito o el comprobante interno.

  Mismo mecanismo que el código de venta y por la misma razón: se
  RESERVA antes de usarse, en una transacción indivisible. Deducirlo de
  lo que ya hay deja una ventana donde dos operaciones sacan el mismo
  número, y en un papel que sale a la calle eso no se puede arreglar
  después.

  La serie es el prefijo de la terminal, así que nadie más escribe en
  ella: dos terminales sin conexión no pueden chocar.
*/
export async function reservarNumeroNoFiscal(tipo: string, serie: string): Promise<number> {
  return db.transaction('rw', db.contador, async () => {
    const clave = `nofiscal:${tipo}:${serie.toUpperCase()}`
    const siguiente = ((await db.contador.get(clave))?.valor ?? 0) + 1
    await db.contador.put({ clave, valor: siguiente, actualizado_en: new Date().toISOString() })
    return siguiente
  })
}

/*
  Alinea el contador con lo que el servidor ya tiene en esa serie.

  Hace falta en una terminal recién instalada —o reinstalada— que si no
  arrancaría en uno y chocaría con todo lo emitido antes. Sólo sube,
  nunca baja: si local está más adelante es porque hay comprobantes
  esperando subir.
*/
export async function alinearNumeroNoFiscal(
  tipo: string,
  serie: string,
  ultimoServidor: number,
) {
  const clave = `nofiscal:${tipo}:${serie.toUpperCase()}`
  await db.transaction('rw', db.contador, async () => {
    const actual = (await db.contador.get(clave))?.valor ?? 0
    if (ultimoServidor > actual) {
      await db.contador.put({
        clave,
        valor: ultimoServidor,
        actualizado_en: new Date().toISOString(),
      })
    }
  })
}
