import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import { ordenarEnLaBase, pedirPagina } from '@/lib/api/ordenEnLaBase'
import type { PedidoDePagina } from '@/lib/api/catalogo'
import { aplicarFiltros } from '@/lib/api/filtrosConsulta'
import type { Filtros } from '@/lib/filtros'

export type Semaforo = 'verde' | 'amarillo' | 'naranja' | 'rojo' | 'violeta' | 'gris'
export type VentanaCae = 'en_plazo' | 'atencion' | 'urgente' | 'vencido' | null

export interface FilaComprobante {
  id: string
  venta_id: string | null
  estado: string
  modalidad: string
  tipo: string
  familia: 'factura' | 'nota_credito' | 'nota_debito'
  punto_venta: number
  numero: number
  comprobante: string
  fecha: string
  receptor_nombre: string
  total: number
  cae: string | null
  cae_vencimiento: string | null
  impresiones: number
  dias_desde_emision: number
  semaforo: Semaforo
  ventana_cae: VentanaCae
  intentos_fallidos: number
  ultimo_intento: string | null
  tiene_nota_credito: boolean
  /* Si a esta venta ya le devolvieron algo por partes. */
  tiene_devoluciones_parciales: boolean
  /*
    Si todavia queda mercaderia sin devolver.

    Distingue una factura devuelta entera de una que tuvo una devolucion
    parcial: las dos tienen nota de credito asociada, pero solo una sigue
    admitiendo devoluciones.
  */
  queda_por_devolver: boolean
}

/** Venta cobrada que todavía no tiene comprobante. Es el caso más grave: ya se cobró. */
export interface VentaSinFacturar {
  id: string
  codigo: string
  total: number
  ocurrido_en: string
  cliente: { nombre: string } | null
  /* Si es un pedido de la tienda pagado en la web: se factura desde Pedidos. */
  pedido_web?: boolean
}

/*
  El día de Oberá de un momento, como AAAA-MM-DD.

  Argentina está en UTC−3 todo el año —no cambia la hora en verano—, así
  que alcanza con correr el reloj tres horas. Depender de la base de
  husos horarios de cada PC sería sumar algo que puede faltar en una
  máquina vieja.
*/
const TRES_HORAS = 3 * 60 * 60 * 1000

export function diaDeObera(momento: Date): string {
  return new Date(momento.getTime() - TRES_HORAS).toISOString().slice(0, 10)
}

/*
  Qué ventas sin factura van al panel rojo.

  Un pedido de la tienda pagado en la web está cobrado y sin factura a
  propósito mientras se prepara: la factura la emite una persona desde
  Pedidos, cuando sabe qué se entrega. Si entrara al panel desde el
  primer minuto, el panel se llenaría de casos normales y dejaría de
  mirarse. Entra cuando se pasó del día del cobro, que es cuando ya es
  un problema.
*/
export function vaAlPanelRojo(
  venta: Pick<VentaSinFacturar, 'id' | 'ocurrido_en'>,
  pedidosPagados: Set<string>,
  ahora: Date = new Date(),
): boolean {
  if (!pedidosPagados.has(venta.id)) return true
  return diaDeObera(new Date(venta.ocurrido_en)) !== diaDeObera(ahora)
}

export const ETIQUETA_SEMAFORO: Record<Semaforo, string> = {
  verde: 'Autorizado e impreso',
  amarillo: 'Autorizado, sin imprimir',
  naranja: 'Esperando autorización',
  rojo: 'Rechazado por ARCA',
  violeta: 'Emitido con CAEA, falta informar',
  gris: 'Anulado',
}

/**
  Una página (de a 50) de los comprobantes, del más nuevo al más viejo
  o en el orden elegido, que pone la base sobre todos. Con la búsqueda
  avanzada, los que cumplen, de cualquier fecha.
*/
export async function listarComprobantes(
  filtro: 'pendientes' | 'todos',
  filtros: Filtros | undefined,
  pagina: PedidoDePagina,
): Promise<{ filas: FilaComprobante[]; total: number }> {
  const armar = (desde: number, hasta: number) => {
  let q = supabase
    .from('vista_comprobante_estado')
    .select('*', { count: 'exact' })
    .range(desde, hasta)

  // Lo que necesita acción: sin CAE todavía, o rechazado, o con CAEA sin informar.
  if (filtro === 'pendientes') {
    q = q.in('estado', ['pendiente', 'rechazado', 'contingencia'])
  }
  if (filtros) {
    q = aplicarFiltros(q, filtros, {
      fecha: 'fecha',
      persona: 'receptor_nombre',
      numero: 'numero',
      puntoVenta: 'punto_venta',
      estado: 'estado',
    })
  }
  return ordenarEnLaBase(
    q,
    pagina.orden,
    {
      estado: 'estado',
      comprobante: ['tipo', 'punto_venta', 'numero'],
      receptor: 'receptor_nombre',
      fecha: 'fecha',
      total: 'total',
      cae: 'cae',
    },
    [['fecha', false], ['numero', false], ['id', false]],
  )
  }
  return pedirPagina<FilaComprobante>(armar, pagina)
}

/** Una sola fila de la vista: para la vista del comprobante, que ofrece devolverlo. */
export async function comprobantePorId(id: string): Promise<FilaComprobante | null> {
  const { data, error } = await supabase.from('vista_comprobante_estado').select('*').eq('id', id).maybeSingle()
  if (error) throw new Error(error.message)
  return (data ?? null) as FilaComprobante | null
}

/*
  Qué devoluciones admite una factura. Las mismas reglas en la lista de
  Facturación y en la vista del comprobante: escritas una vez.

  · Entera: una factura autorizada que todavía no se devolvió. Sobre una
    nota de crédito no tiene sentido, y sobre una factura ya devuelta
    duplicaría el reingreso de stock.
  · Por partes: sigue mientras quede algo. No la corta una nota de
    crédito —cada devolución parcial emite la suya—; la corta que no
    quede mercadería sin devolver.
  · Agrupada: una factura de fin de mes no tiene una venta sino varias;
    se devuelve venta por venta, desde la lista de sus ventas.
*/
export function devolucionesPosibles(
  c: FilaComprobante,
  puedeEmitir: boolean,
): { entera: boolean; parte: boolean; agrupada: boolean } {
  const facturaAutorizada = puedeEmitir && c.familia === 'factura' && c.estado === 'autorizado'
  return {
    entera: facturaAutorizada && !c.tiene_nota_credito && !c.tiene_devoluciones_parciales && !!c.venta_id,
    parte: facturaAutorizada && c.queda_por_devolver && !!c.venta_id,
    agrupada: c.familia === 'factura' && !c.venta_id,
  }
}

/*
  Ventas cobradas sin comprobante.

  No sale de la vista de comprobantes justamente porque el comprobante
  no existe. Es la fuga que importa: la plata ya entró y no hay factura.
  Puede pasar si se cae ARCA justo al cobrar y además falla el armado
  local del comprobante.
*/
export async function ventasSinFacturar(): Promise<VentaSinFacturar[]> {
  // De a mil: con una sola consulta el servidor cortaba en mil
  // comprobantes y una venta facturada después podía verse «sin factura».
  const conComprobante = await todasLasFilas<{ venta_id: string }>((desde, hasta) =>
    supabase
      .from('comprobante')
      .select('venta_id')
      .neq('estado', 'anulado')
      .not('venta_id', 'is', null)
      .order('id')
      .range(desde, hasta),
  )

  const yaFacturadas = new Set(conComprobante.map((c) => c.venta_id))

  // Sin permiso para verlos, la consulta vuelve vacía y el panel queda
  // como antes: todo lo que no tiene factura, a la vista.
  const pedidos = await todasLasFilas<{ venta_id: string }>((desde, hasta) =>
    supabase.from('pedido_tienda').select('venta_id').eq('pagado_en_la_web', true).order('id').range(desde, hasta),
  ).catch(() => [])
  const pedidosPagados = new Set(pedidos.map((p) => p.venta_id))

  /*
    Sólo las que se cobraron CON la promesa de una factura.

    Una venta marcada como no fiscal no está esperando ningún comprobante
    de ARCA: alguien decidió, con permiso y dejando su nombre, que no
    lleva. Si entrara acá, el panel rojo —que existe para el caso grave,
    la plata que entró sin respaldo fiscal— se llenaría de casos
    normales, y en dos semanas nadie lo mira. Un semáforo que grita
    siempre deja de ser un semáforo.
  */
  // Todas (antes, las últimas 200): la pantalla muestra de a 50.
  const data = await todasLasFilas<VentaSinFacturar>((desde, hasta) =>
    supabase
      .from('venta')
      .select('id, codigo, total, ocurrido_en, cliente:cliente_id(nombre)')
      .eq('estado', 'cobrada')
      .eq('documentacion', 'fiscal')
      .order('ocurrido_en', { ascending: false })
      .order('id')
      .range(desde, hasta),
  )

  return data
    .filter((v) => !yaFacturadas.has(v.id) && vaAlPanelRojo(v, pedidosPagados))
    .map((v) => ({ ...v, pedido_web: pedidosPagados.has(v.id) }))
}

/** Cuántos comprobantes esperan resolución. Para el aviso del menú. */
export async function contarPendientes(): Promise<number> {
  const { count } = await supabase
    .from('comprobante')
    .select('id', { count: 'exact', head: true })
    .in('estado', ['pendiente', 'rechazado', 'contingencia'])
  return count ?? 0
}

/*
  Le pide el CAE a ARCA para un comprobante ya armado.

  La Edge Function devuelve 500 con un cuerpo JSON cuando falla. El
  cliente de Supabase no lo expone directo: hay que leerlo del context,
  o el cajero termina viendo "Edge Function returned a non-2xx status
  code", que no le dice nada a nadie.
*/
export async function solicitarCae(comprobanteId: string): Promise<{ cae: string | null }> {
  const { data, error } = await supabase.functions.invoke('arca-wsfe-solicitar-cae', {
    body: { comprobante_id: comprobanteId },
  })

  if (error) {
    let detalle = error.message
    const contexto = (error as { context?: Response }).context
    if (contexto && typeof contexto.json === 'function') {
      try {
        const cuerpo = await contexto.json()
        if (cuerpo?.error) detalle = cuerpo.error
      } catch {
        // El cuerpo no era JSON: queda el mensaje genérico.
      }
    }
    throw new Error(detalle)
  }

  if (!data?.ok) throw new Error(data?.error ?? 'ARCA no devolvió un resultado.')
  if (!data.aprobado) {
    const obs = (data.observaciones ?? [])
      .map((o: { codigo: string; mensaje: string }) => `${o.codigo}: ${o.mensaje}`)
      .join(' · ')
    throw new Error(obs || 'ARCA rechazó el comprobante.')
  }
  return { cae: data.cae }
}

/*
  Devuelve una venta entera.

  Una sola llamada hace las tres cosas que componen una devolución
  —reingresar el stock, sacarle la deuda al cliente y armar la nota de
  crédito— dentro de la misma transacción. Después se le pide el CAE a
  la nota, que es lo único que depende de que ARCA conteste.

  Si el pedido de CAE falla, la devolución ya está hecha: la nota queda
  en la cola de Facturación y se reintenta desde ahí. Al revés —no
  devolverle la plata al cliente porque ARCA no responde— sería
  inaceptable con la persona en el mostrador.
*/
export async function devolverVenta(
  ventaId: string,
  motivo: string,
): Promise<{ notaCreditoId: string | null; cae: string | null; problema: string | null }> {
  const { data: notaCreditoId, error } = await supabase.rpc('anular_venta_con_nota_credito', {
    p_venta_id: ventaId,
    p_motivo: motivo,
  })
  if (error) throw new Error(error.message)

  // La venta no estaba facturada: no hay nada que pedirle a ARCA.
  if (!notaCreditoId) return { notaCreditoId: null, cae: null, problema: null }

  try {
    const { cae } = await solicitarCae(notaCreditoId as string)
    return { notaCreditoId: notaCreditoId as string, cae, problema: null }
  } catch (e) {
    return {
      notaCreditoId: notaCreditoId as string,
      cae: null,
      problema: e instanceof Error ? e.message : 'ARCA no respondió.',
    }
  }
}

/*
  Arma el comprobante de una venta cobrada y le pide el CAE.

  Los dos pasos están separados a propósito: si preparar_comprobante()
  funcionó y ARCA falló, el comprobante YA EXISTE con su número
  reservado y queda en la cola para reintentar. El número no se libera
  nunca — saltear un número es un problema fiscal.
*/
export async function facturarVenta(ventaId: string): Promise<{ comprobanteId: string; cae: string | null }> {
  const { data: comprobanteId, error } = await supabase.rpc('preparar_comprobante', {
    p_venta_id: ventaId,
  })
  if (error) throw new Error(`No se pudo armar el comprobante: ${error.message}`)

  const { cae } = await solicitarCae(comprobanteId as string)
  return { comprobanteId: comprobanteId as string, cae }
}

/*
  El comprobante interno que después se factura (fase-03, punto 8). La
  base arma la factura con fecha de hoy, sin tocar stock ni caja, y deja
  el interno enlazado a ella. El CAE se pide acá: si ARCA no responde, la
  factura queda pendiente y se reintenta desde Facturación.
*/
export async function facturarComprobanteInterno(
  id: string,
): Promise<{ comprobanteId: string; cae: string | null; problema: string | null }> {
  const { data, error } = await supabase.rpc('facturar_comprobante_interno', { p_id: id })
  if (error) throw new Error(error.message)
  const comprobanteId = data as string
  try {
    const { cae } = await solicitarCae(comprobanteId)
    return { comprobanteId, cae, problema: null }
  } catch (e) {
    return { comprobanteId, cae: null, problema: e instanceof Error ? e.message : 'ARCA no respondió.' }
  }
}

/*
  ─────────────────────────────────────────────────────────────
  Por facturar: ventas a cuenta corriente que esperan su factura

  Se cobraron a cuenta y sin factura a propósito —el cliente no la quiso
  en el momento— y el encargado las factura después: de a una, o juntas
  en una sola factura, que es lo del mes de ese cliente.

  No van al panel rojo: no son una fuga, son una decisión. El panel rojo
  existe para la plata que entró sin respaldo por un problema.
  ─────────────────────────────────────────────────────────────
*/

export interface VentaPorFacturar {
  id: string
  codigo: string
  cliente_id: string
  cliente: string
  condicion_iva_id: number
  ocurrido_en: string
  total: number
  tiene_devoluciones: boolean
}

export interface ClientePorFacturar {
  cliente_id: string
  cliente: string
  ventas: VentaPorFacturar[]
  total: number
}

export async function ventasPorFacturar(): Promise<VentaPorFacturar[]> {
  const { data, error } = await supabase
    .from('vista_venta_por_facturar')
    .select('*')
    .order('ocurrido_en')
  if (error) throw new Error(error.message)
  return ((data ?? []) as VentaPorFacturar[]).map((v) => ({ ...v, total: Number(v.total) }))
}

/** Las ventas pendientes, juntas por cliente, el que más debe arriba. */
export function agruparPorCliente(ventas: VentaPorFacturar[]): ClientePorFacturar[] {
  const porCliente = new Map<string, ClientePorFacturar>()
  for (const v of ventas) {
    const c = porCliente.get(v.cliente_id) ?? { cliente_id: v.cliente_id, cliente: v.cliente, ventas: [], total: 0 }
    c.ventas.push(v)
    c.total = Math.round((c.total + v.total) * 100) / 100
    porCliente.set(v.cliente_id, c)
  }
  return [...porCliente.values()].sort((a, b) => b.total - a.total)
}

/*
  Una factura con las ventas elegidas, y el CAE.

  Igual que facturar una venta: si el armado anduvo y ARCA falló, la
  factura ya existe con su número y queda en la lista para reintentar.
*/
export async function facturarPendientes(
  ventaIds: string[],
): Promise<{ comprobanteId: string; cae: string | null; problema: string | null }> {
  const { data: comprobanteId, error } = await supabase.rpc('facturar_ventas_pendientes', {
    p_venta_ids: ventaIds,
  })
  if (error) throw new Error(error.message)

  try {
    const { cae } = await solicitarCae(comprobanteId as string)
    return { comprobanteId: comprobanteId as string, cae, problema: null }
  } catch (e) {
    return {
      comprobanteId: comprobanteId as string,
      cae: null,
      problema: e instanceof Error ? e.message : 'ARCA no respondió.',
    }
  }
}

export interface VentaDeFactura {
  id: string
  codigo: string
  total: number
  ocurrido_en: string
}

/** Las ventas que cubre una factura agrupada. Para devolverlas de a una. */
export async function ventasDeFactura(comprobanteId: string): Promise<VentaDeFactura[]> {
  const { data, error } = await supabase
    .from('comprobante_venta')
    .select('venta:venta_id(id, codigo, total, ocurrido_en)')
    .eq('comprobante_id', comprobanteId)
  if (error) throw new Error(error.message)
  return ((data ?? []) as unknown as { venta: VentaDeFactura | VentaDeFactura[] }[])
    .map((f) => (Array.isArray(f.venta) ? f.venta[0] : f.venta))
    .filter(Boolean)
    .map((v) => ({ ...v, total: Number(v.total) }))
    .sort((a, b) => a.ocurrido_en.localeCompare(b.ocurrido_en))
}
