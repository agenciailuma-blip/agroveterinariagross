import { db } from '@/lib/local/db'
import { encolar } from '@/lib/local/sync'
import { abrirCliente, abrirVenta } from '@/lib/local/cifrado'
import { datosDePercepcion } from '@/lib/local/caea'
import { alCentavo, desglosarIva, percepcionIibb } from '@/lib/local/factura'
import type { VentaLineaLocal, VentaLocal } from '@/lib/local/db'
import { faltaEnCheque, paraLaBase } from '@/lib/api/cheques'
import type { DatosCheque } from '@/lib/api/cheques'
import { faltaEnFiado, paraLaBase as fiadoParaLaBase } from '@/lib/api/fiados'
import type { DatosFiado } from '@/lib/api/fiados'
import { diaDeObera } from '@/lib/api/facturacion'
import { vencidoAl } from '@/lib/vencido'
import type { Vencido } from '@/lib/vencido'

/*
  ─────────────────────────────────────────────────────────────
  Cobro sin conexión

  Cobrar es la operación más delicada del sistema: mueve plata, descuenta
  stock y genera deuda, las tres cosas a la vez. En el servidor eso lo
  resuelve cobrar_venta() en una sola transacción — todo o nada.

  Sin conexión no hay transacción posible contra el servidor, así que la
  pregunta es qué se replica acá. La respuesta NO es reescribir la lógica
  en JavaScript: dos implementaciones de la misma regla en dos lenguajes
  se separan con el tiempo, y el día que se separen nadie va a saber cuál
  de las dos tiene razón.

  Lo que se hace es partir la operación en dos mitades:

    VALIDAR acá. Las mismas cuatro condiciones que verifica el servidor,
    para no aceptar en el mostrador un cobro que después va a rebotar.
    Un cobro rechazado tres horas más tarde, con el cliente en la casa,
    no se puede deshacer.

    ESCRIBIR allá. Los pagos y la llamada a cobrar_venta() van a la
    bandeja de salida. Cuando vuelve internet, el servidor ejecuta la
    misma función de siempre y sigue siendo la única autoridad sobre lo
    que realmente pasó.

  Lo local queda como un adelanto de lo que va a pasar, no como la
  verdad. Por eso el estado local se puede pisar sin miedo cuando baja
  el dato real.
  ─────────────────────────────────────────────────────────────
*/

export interface VentaCola {
  id: string
  codigo: string
  total: number
  ocurrido_en: string
  enviada_caja_en: string | null
  nombre_para_llamar: string | null
  cliente: { nombre: string } | null
  vendedor: { nombre: string } | null
  /** La percepción de IIBB que va a llevar. Cero salvo a un Responsable Inscripto. */
  percepcion: number
}

export async function listarColaLocal(): Promise<VentaCola[]> {
  const ventas = await Promise.all(
    (await db.venta.where('estado').equals('en_caja').toArray()).map(abrirVenta),
  )
  ventas.sort((a, b) => (a.enviada_caja_en ?? '').localeCompare(b.enviada_caja_en ?? ''))

  // Sólo se abren los clientes que tienen una venta en la cola: con la
  // lista entera, cada refresco de la cola abriría todos los nombres.
  const ids = [...new Set(ventas.map((v) => v.cliente_id))]
  const guardados = (await db.cliente.bulkGet(ids)).filter((c) => c !== undefined)
  const abiertos = await Promise.all(guardados.map(abrirCliente))
  const clientes = new Map(abiertos.map((c) => [c.id, c.nombre]))
  const inscriptos = new Set(abiertos.filter((c) => c.condicion_iva_id === 1).map((c) => c.id))

  return Promise.all(ventas.map(async (v) => ({
    id: v.id,
    codigo: v.codigo,
    total: Number(v.total),
    ocurrido_en: v.ocurrido_en,
    enviada_caja_en: v.enviada_caja_en,
    nombre_para_llamar: v.nombre_para_llamar ?? null,
    cliente: { nombre: clientes.get(v.cliente_id) ?? 'Consumidor Final' },
    // El nombre del vendedor no está en la base local: no se replican
    // usuarios. Sin conexión la caja ve la venta igual, sin ese dato.
    vendedor: null,
    percepcion: inscriptos.has(v.cliente_id) ? await percepcionDeVentaLocal(v.id) : 0,
  })))
}

export async function hayColaLocal(): Promise<boolean> {
  return (await db.venta.where('estado').equals('en_caja').count()) > 0
}

export interface VentaCompletaLocal {
  id: string
  codigo: string
  estado: string
  total: number
  descuento_total: number
  lista_precio_id: string | null
  /** Recargo del plan de cuotas, ya incluido en los precios de las líneas. */
  recargo_porcentaje?: number
  medio_pago_previsto_id: string | null
  cuotas_previstas: number | null
  /*
    Opcional a propósito: una terminal que se sincronizó antes de que
    esta columna existiera no la tiene guardada. Quien la lee asume
    'fiscal', que es el valor por omisión de la base y el único que no
    puede hacer daño — como mucho se emite una factura de más.
  */
  documentacion?: 'fiscal' | 'no_fiscal'
  observaciones: string | null
  cliente: {
    id: string
    nombre: string
    numero_documento: string | null
    tipo_documento_id: number | null
    codigo: string | null
    condicion_iva_id: number
    cuenta_corriente: boolean
    limite_credito: number | null
  } | null
  vendedor: { id: string; nombre: string } | null
  venta_linea: {
    id: string
    orden: number
    codigo_producto: string
    descripcion: string
    cantidad: number
    precio_original: number
    precio_acordado: number
    precio_unitario: number
    motivo_modificacion: string | null
    concepto?: string | null
  }[]
}

export async function obtenerVentaLocal(id: string): Promise<VentaCompletaLocal | null> {
  const guardada = await db.venta.get(id)
  if (!guardada) return null
  const v = await abrirVenta(guardada)

  const lineas = await db.venta_linea.where('venta_id').equals(id).toArray()
  lineas.sort((a, b) => a.orden - b.orden)

  const guardado = await db.cliente.get(v.cliente_id)
  const cliente = guardado ? await abrirCliente(guardado) : undefined

  return {
    id: v.id,
    codigo: v.codigo,
    estado: v.estado,
    total: Number(v.total),
    descuento_total: Number(v.descuento_total ?? 0),
    lista_precio_id: v.lista_precio_id,
    recargo_porcentaje: Number(v.recargo_porcentaje ?? 0),
    medio_pago_previsto_id: v.medio_pago_previsto_id,
    cuotas_previstas: v.cuotas_previstas,
    observaciones: v.observaciones,
    cliente: cliente
      ? {
          id: cliente.id,
          nombre: cliente.nombre,
          numero_documento: cliente.numero_documento,
          tipo_documento_id: cliente.tipo_documento_id ?? null,
          codigo: cliente.codigo,
          condicion_iva_id: cliente.condicion_iva_id,
          cuenta_corriente: cliente.cuenta_corriente,
          limite_credito: cliente.limite_credito,
        }
      : null,
    vendedor: null,
    venta_linea: lineas.map((l) => ({
      id: l.id,
      orden: l.orden,
      codigo_producto: l.codigo_producto,
      descripcion: l.descripcion,
      cantidad: Number(l.cantidad),
      precio_original: Number(l.precio_original),
      precio_acordado: Number(l.precio_acordado),
      precio_unitario: Number(l.precio_unitario),
      motivo_modificacion: l.motivo_modificacion,
      concepto: l.concepto ?? null,
    })),
  }
}

function totalDeLineas(lineas: VentaLineaLocal[]): number {
  return Math.round(lineas.reduce((s, l) => s + Number(l.cantidad) * Number(l.precio_unitario), 0) * 100) / 100
}

/*
  El precio que ve el cliente: el acordado, con la lista del medio de
  pago y el recargo del plan de cuotas.

  Los dos se multiplican, no se suman, y en este orden: es el mismo
  redondeo al centavo que hace aplicar_lista_a_venta() en el servidor.
  Si las dos cuentas dieran distinto, la venta cobrada sin internet
  llegaría al servidor con un total que no cierra con los pagos.
*/
function precioCon(acordado: number, ajuste: number, recargo: number): number {
  return Math.round(acordado * (1 + ajuste / 100) * (1 + recargo / 100) * 100) / 100
}

/*
  Recalcula la venta con otra lista de precios.

  Réplica exacta de aplicar_lista_a_venta(): siempre parte del precio
  ACORDADO, nunca del último calculado. Es lo que evita que cambiar dos
  veces de medio de pago acumule recargos sobre recargos, o que pise la
  rebaja que el vendedor le hizo al cliente.

  Ojo: acá el cambio queda sólo en la copia local. La lista definitiva la
  aplica el servidor al procesar el cobro, con la misma función de
  siempre — por eso se manda el id de la lista junto con el cobro.
*/
export async function aplicarListaLocal(
  ventaId: string,
  listaId: string | null,
  recargoPorcentaje = 0,
): Promise<number> {
  const venta = await db.venta.get(ventaId)
  if (!venta) throw new Error('La venta no está en esta computadora.')
  if (!['borrador', 'en_caja'].includes(venta.estado)) {
    throw new Error(`La venta está ${venta.estado} y ya no admite cambios de precio.`)
  }

  const recargo = Number(recargoPorcentaje) || 0
  if (recargo < 0 || recargo > 100) {
    throw new Error(`El recargo tiene que estar entre 0 y 100 por ciento, y es ${recargo}.`)
  }

  let ajuste = 0
  if (listaId) {
    const lista = await db.lista_precio.get(listaId)
    if (!lista || !lista.activo || lista.eliminado_en) {
      throw new Error('La lista de precios no está disponible en esta computadora.')
    }
    ajuste = Number(lista.ajuste_porcentaje ?? 0)
  }

  const lineas = await db.venta_linea.where('venta_id').equals(ventaId).toArray()
  const recalculadas = lineas.map((l) => ({
    ...l,
    precio_unitario: precioCon(Number(l.precio_acordado), ajuste, recargo),
  }))
  await db.venta_linea.bulkPut(recalculadas)

  const total = totalDeLineas(recalculadas)
  await db.venta.update(ventaId, {
    lista_precio_id: listaId,
    recargo_porcentaje: recargo,
    total,
  })
  return total
}

export async function saldoCuentaCorrienteLocal(clienteId: string): Promise<number> {
  const fila = await db.saldo_cuenta_corriente.get(clienteId)
  return Number(fila?.saldo ?? 0)
}

/** Lo vencido del cliente al día dado (AAAA-MM-DD, en Oberá). */
export async function vencidoLocal(clienteId: string, dia: string): Promise<Vencido> {
  const fila = await db.saldo_cuenta_corriente.get(clienteId)
  return vencidoAl(fila?.pendientes, dia)
}

export interface PagoLocal {
  medio_pago_id: string
  importe: number
  cuotas: number
  referencia: string | null
  /** Cuando se paga con cheque: banco, número, fecha de pago, librador. */
  datos_cheque?: DatosCheque | null
  /** Cuando va fiado: DNI, nombre, domicilio, teléfono y cuándo paga. */
  datos_fiado?: DatosFiado | null
}

/*
  Las mismas validaciones que hace cobrar_venta() en el servidor.

  Se mantienen en el mismo orden y con los mismos mensajes a propósito:
  si alguna vez divergen, que sea evidente al leerlas una al lado de la
  otra. Cualquier cambio en la función de la base tiene que replicarse
  acá, y al revés.
*/
/*
  La percepción de IIBB que se cobra con la venta, calculada en esta
  computadora: la misma cuenta que percepcion_de_venta() en la base y
  que la factura por contingencia. Sirve sin internet.

  Sólo alcanza a un Responsable Inscripto, y a un Responsable Inscripto
  la venta siempre sale con factura: por eso no hace falta mirar si se
  eligió «sin factura».
*/
export async function percepcionDeVentaLocal(ventaId: string): Promise<number> {
  const guardada = await db.venta.get(ventaId)
  if (!guardada) return 0
  const venta = await abrirVenta(guardada)
  const guardado = await db.cliente.get(venta.cliente_id)
  if (!guardado) return 0
  const cliente = await abrirCliente(guardado)
  if (cliente.condicion_iva_id !== 1) return 0

  const lineas = await db.venta_linea.where('venta_id').equals(ventaId).toArray()
  const porcentajes = new Map((await db.alicuota_iva.toArray()).map((a) => [a.id, Number(a.porcentaje)]))
  const neto = alCentavo(
    desglosarIva(
      lineas.map((l) => ({
        importe: Number(l.cantidad) * Number(l.precio_unitario),
        alicuota_iva_id: l.alicuota_iva_id,
        condicion_iva: l.condicion_iva,
      })),
      porcentajes,
    ).reduce((s, a) => s + a.base_imponible, 0),
  )
  return percepcionIibb(neto, await datosDePercepcion(cliente))
}

async function validarCobro(
  venta: VentaLocal,
  lineas: VentaLineaLocal[],
  pagos: PagoLocal[],
  /** Quien autorizó, con su PIN, venderle a cuenta corriente a un cliente con deuda vencida. */
  vencidoAutorizadoPor: string | null = null,
  /** Sale con factura ahora. Con proforma, la percepción va en la factura de después. */
  conFactura = true,
): Promise<void> {
  if (!['borrador', 'en_caja'].includes(venta.estado)) {
    throw new Error(`La venta está ${venta.estado} y no se puede cobrar.`)
  }
  if (!lineas.length) throw new Error('La venta no tiene productos.')

  /*
    Lo que hay que cobrar es la venta más la percepción, si le toca. La
    base acepta también la venta sola —la usan la tienda web y las cajas
    con una versión anterior—, pero esta caja cobra siempre la factura
    entera: si no, la factura sale por más de lo que entró.

    Con proforma no hay factura ahora: se cobra la venta sola, igual que
    lo que muestra la pantalla. Si después se factura, la percepción la
    calcula esa factura y entra a la cuenta en ese momento. Hasta el
    16/12 se sumaba igual y la proforma a un Responsable Inscripto no se
    podía cobrar.
  */
  const pagado = Math.round(pagos.reduce((s, p) => s + Number(p.importe), 0) * 100) / 100
  const percepcion = conFactura ? await percepcionDeVentaLocal(venta.id) : 0
  const aCobrar = alCentavo(Number(venta.total) + percepcion)
  if (Math.abs(pagado - aCobrar) > 0.01) {
    throw new Error(
      percepcion > 0
        ? `Los pagos suman ${pagado} y hay que cobrar ${aCobrar}: ${venta.total} de la venta más ${percepcion} de percepción de IIBB.`
        : `Los pagos suman ${pagado} y el total es ${venta.total}.`,
    )
  }

  const medios = new Map((await db.medio_pago.toArray()).map((m) => [m.id, m]))

  /*
    Un cheque sin sus datos no entra. La base lo aceptaría igual —un
    cheque que ya está en el cajón tiene que figurar—, pero el que puede
    completarlo es el cajero, ahora, con el papel en la mano: después
    el cliente ya se fue.
  */
  for (const p of pagos) {
    if (medios.get(p.medio_pago_id)?.tipo !== 'cheque') continue
    const falta = p.datos_cheque ? faltaEnCheque(p.datos_cheque) : 'Faltan los datos del cheque.'
    if (falta) throw new Error(`Cheque de ${p.importe}: ${falta}`)
  }

  // Un fiado sin DNI es una deuda que no se le puede cobrar a nadie. La base tampoco lo acepta.
  for (const p of pagos) {
    if (medios.get(p.medio_pago_id)?.tipo !== 'fiado') continue
    const falta = p.datos_fiado ? faltaEnFiado(p.datos_fiado) : 'Faltan los datos de quien se lo lleva.'
    if (falta) throw new Error(`Fiado: ${falta}`)
  }

  // Parte financiada en cuenta corriente
  const ctaCte = pagos
    .filter((p) => medios.get(p.medio_pago_id)?.tipo === 'cuenta_corriente')
    .reduce((s, p) => s + Number(p.importe), 0)

  if (ctaCte <= 0) return

  const guardado = await db.cliente.get(venta.cliente_id)
  if (!guardado) {
    throw new Error('El cliente no está en esta computadora, no se puede validar el crédito.')
  }
  const cliente = await abrirCliente(guardado)
  if (!cliente.cuenta_corriente) {
    throw new Error(`El cliente ${cliente.nombre} no tiene cuenta corriente habilitada.`)
  }
  if (cliente.limite_credito != null) {
    const saldo = await saldoCuentaCorrienteLocal(cliente.id)
    if (saldo + ctaCte > Number(cliente.limite_credito)) {
      throw new Error(
        `Excede el límite de crédito: saldo ${saldo}, esta venta ${ctaCte}, límite ${cliente.limite_credito}.`,
      )
    }
  }

  /*
    Respuesta 7 de Lucas: a quien debe vencido no se le suma deuda sin
    que un encargado lo autorice. Lo vencido el día de la venta, como en
    la base. Que el que autorizó pueda hacerlo lo mira quien pidió el
    PIN (ver autorizarVencidoEnCaja); acá sólo que alguien lo hizo.
  */
  const vencido = await vencidoLocal(cliente.id, diaDeObera(new Date(venta.ocurrido_en)))
  if (vencido.monto > 0 && !vencidoAutorizadoPor) {
    throw new Error(
      `${cliente.nombre} tiene deuda vencida: para venderle a cuenta corriente, lo tiene que autorizar un encargado con su PIN.`,
    )
  }
}

/*
  Cobra la venta desde la terminal.

  Se encola en el orden en que el servidor lo necesita: primero los
  pagos, después cobrar_venta(), que los lee para validar que sumen el
  total. El lote es el id de la venta, así el motor de sincronización ya
  sabe que van juntos y en orden — y si uno falla, corta el lote entero
  en vez de dejar una venta cobrada a medias.

  Los ids de los pagos los genera la terminal, igual que los de la venta:
  si un reenvío duplica el pedido, choca contra la clave primaria en vez
  de cargar el pago dos veces.
*/
export async function cobrarLocal(datos: {
  ventaId: string
  cajaId: string | null
  cajeroId: string
  pagos: PagoLocal[]
  vencidoAutorizadoPor?: string | null
  /** Sale con factura ahora (lo de siempre). Falso con proforma. */
  conFactura?: boolean
}): Promise<void> {
  const guardada = await db.venta.get(datos.ventaId)
  if (!guardada) throw new Error('La venta no está en esta computadora.')
  const venta = await abrirVenta(guardada)

  const lineas = await db.venta_linea.where('venta_id').equals(datos.ventaId).toArray()
  await validarCobro(venta, lineas, datos.pagos, datos.vencidoAutorizadoPor ?? null, datos.conFactura ?? true)

  await encolar(datos.ventaId, [
    ...datos.pagos.map((p, i) => ({
      tipo: 'insert' as const,
      tabla: 'venta_pago',
      datos: {
        id: crypto.randomUUID(),
        venta_id: datos.ventaId,
        medio_pago_id: p.medio_pago_id,
        importe: p.importe,
        cuotas: p.cuotas,
        referencia: p.referencia,
        // Sólo si es un cheque: el resto de los pagos viaja igual que siempre.
        ...(p.datos_cheque ? { datos_cheque: paraLaBase(p.datos_cheque, p.importe) } : {}),
        ...(p.datos_fiado ? { datos_fiado: fiadoParaLaBase(p.datos_fiado) } : {}),
      },
      descripcion: `${venta.codigo} · pago ${i + 1}`,
    })),
    {
      tipo: 'rpc' as const,
      tabla: 'cobrar_venta',
      datos: {
        p_venta_id: datos.ventaId,
        p_caja_id: datos.cajaId,
        p_cajero_id: datos.cajeroId,
        // Sólo si hizo falta: el cobro de siempre viaja igual que siempre.
        ...(datos.vencidoAutorizadoPor ? { p_vencido_autorizado_por: datos.vencidoAutorizadoPor } : {}),
      },
      descripcion: `${venta.codigo} · cobro`,
    },
  ])

  await aplicarEfectoLocal(venta, lineas, datos.pagos)
}

/*
  Adelanta en la copia local lo que el servidor va a hacer.

  No es la verdad: es para que el cajero vea la venta salir de la cola y
  el vendedor de al lado no le venda la última unidad que se acaba de
  llevar el cliente. Cuando la operación sube, el servidor recalcula
  todo desde los movimientos y lo que baje pisa esto sin problema.

  El stock puede quedar momentáneamente distinto del real si otra
  terminal vendió lo mismo estando también sin conexión. Es exactamente
  el caso que el diseño "por movimientos y no por saldos" viene a
  resolver: entran las dos ventas, el saldo queda negativo, y eso es una
  alerta visible en vez de una venta perdida en silencio.
*/
async function aplicarEfectoLocal(
  venta: VentaLocal,
  lineas: VentaLineaLocal[],
  pagos: PagoLocal[],
): Promise<void> {
  await db.venta.update(venta.id, { estado: 'cobrada' })

  for (const l of lineas) {
    if (!l.producto_id) continue
    const saldo = await db.saldo.get(l.producto_id)
    if (!saldo) continue
    await db.saldo.update(l.producto_id, {
      cantidad: Number(saldo.cantidad) - Number(l.cantidad),
    })
  }

  const medios = new Map((await db.medio_pago.toArray()).map((m) => [m.id, m]))
  const ctaCte = pagos
    .filter((p) => medios.get(p.medio_pago_id)?.tipo === 'cuenta_corriente')
    .reduce((s, p) => s + Number(p.importe), 0)

  if (ctaCte > 0) {
    const actual = await db.saldo_cuenta_corriente.get(venta.cliente_id)
    await db.saldo_cuenta_corriente.put({
      // Los cargos impagos quedan como estaban: el de esta venta vence
      // más adelante y no cambia lo vencido. Los rehace la base al subir.
      ...actual,
      cliente_id: venta.cliente_id,
      saldo: Number(actual?.saldo ?? 0) + ctaCte,
      actualizado_en: new Date().toISOString(),
    })
  }
}

export interface LineaDeseada {
  /** La línea que ya existía. Nulo si es un producto que se agrega. */
  venta_linea_id: string | null
  producto_id: string | null
  cantidad: number
  /**
    Sólo en una línea nueva de un producto de precio en cada venta: el
    precio que se escribió. Para cualquier otro producto se ignora, igual
    que en el servidor.
  */
  precio?: number | null
}

/*
  Deja la venta con las líneas indicadas, en la copia local.

  Réplica de editar_venta_en_caja(). Igual que allá, se declara el
  resultado y no los cambios: es lo que hace que reintentar la operación
  desde la bandeja de salida sea inofensivo.

  Y por la misma razón que en el servidor, acá tampoco se toca el precio
  acordado. De una línea que ya existía sólo cambia la cantidad; el
  precio de una nueva se calcula igual que lo haría el servidor, desde
  el precio del producto y el ajuste de la lista que la venta tiene.
*/
export async function editarVentaLocal(
  ventaId: string,
  deseadas: LineaDeseada[],
): Promise<number> {
  const venta = await db.venta.get(ventaId)
  if (!venta) throw new Error('La venta no está en esta computadora.')
  if (!['borrador', 'en_caja'].includes(venta.estado)) {
    throw new Error(`La venta está ${venta.estado} y ya no se puede corregir.`)
  }
  if (!deseadas.length) {
    throw new Error('La venta tiene que quedar con al menos un producto. Si no va nada, anulala.')
  }

  let ajuste = 0
  if (venta.lista_precio_id) {
    const lista = await db.lista_precio.get(venta.lista_precio_id)
    ajuste = Number(lista?.ajuste_porcentaje ?? 0)
  }
  /*
    El recargo por cuotas NO se aplica acá, igual que en el servidor: la
    línea nueva entra con la lista y nada más. Quien edita en la caja ya
    tiene un medio de pago elegido, así que la pantalla vuelve a aplicar
    lista y recargo apenas termina la corrección, y ahí los precios de
    todas las líneas quedan parejos.

    Se deja explícito porque es exactamente el tipo de cosa que se
    "arregla" acá sin mirar el servidor, y entonces la venta cobrada sin
    internet llega con un total que allá no da igual.
  */

  const actuales = await db.venta_linea.where('venta_id').equals(ventaId).toArray()
  const porId = new Map(actuales.map((l) => [l.id, l]))
  const ahora = new Date().toISOString()
  const quedan: VentaLineaLocal[] = []

  let orden = 0
  for (const d of deseadas) {
    orden += 1
    if (d.cantidad <= 0) {
      throw new Error('Una cantidad tiene que ser mayor que cero. Para sacar el producto, quitalo.')
    }

    if (d.venta_linea_id) {
      const linea = porId.get(d.venta_linea_id)
      if (!linea) throw new Error('Una de las líneas no pertenece a esta venta.')
      quedan.push({ ...linea, cantidad: d.cantidad, orden, actualizado_en: ahora })
      continue
    }

    const p = d.producto_id ? await db.producto.get(d.producto_id) : undefined
    if (!p) throw new Error('Ese producto no está en esta computadora.')

    const base = p.precio_en_cada_venta && d.precio && d.precio > 0
      ? Math.round(d.precio * 100) / 100
      : Number(p.precio_venta)
    quedan.push({
      id: crypto.randomUUID(),
      venta_id: ventaId,
      orden,
      producto_id: p.id,
      codigo_producto: p.codigo,
      descripcion: p.nombre_interno,
      cantidad: d.cantidad,
      precio_original: base,
      precio_acordado: base,
      precio_unitario: precioCon(base, ajuste, 0),
      motivo_modificacion: null,
      alicuota_iva_id: p.alicuota_iva_id,
      condicion_iva: p.condicion_iva,
      actualizado_en: ahora,
    })
  }

  const sacadas = actuales.filter((l) => !quedan.some((q) => q.id === l.id)).map((l) => l.id)
  if (sacadas.length) await db.venta_linea.bulkDelete(sacadas)
  await db.venta_linea.bulkPut(quedan)

  const total = totalDeLineas(quedan)
  await db.venta.update(ventaId, { total })
  return total
}
