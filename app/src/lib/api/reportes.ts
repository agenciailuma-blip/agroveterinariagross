import { supabase } from '@/lib/supabase'
import { sumarDias } from '@/lib/api/cheques'
import type { Celda, ColumnaDeListado, Listado } from '@/lib/importacion/exportar'

/*
  ─────────────────────────────────────────────────────────────
  Los reportes avanzados

  Lo pidió Gross el 23/11: cuánto vale la mercadería en stock, las
  ventas por rubro de ARCA y las ventas online. Se sumaron la mercadería
  parada y el margen, que salen de los mismos datos.

  La base devuelve los renglones por producto —`reporte_mercaderia` y
  `reporte_ventas`— y acá se arma cada corte. Son cientos de filas: así
  cambiar de corte o de días no vuelve a preguntar al servidor.

  ─── LO QUE HAY QUE SABER PARA LEER LOS NÚMEROS ───

  · Costo y precio van los dos CON IVA, que es como los guarda el sistema.
    El margen compara lo mismo con lo mismo.
  · El margen usa el costo que tenía el producto al venderse: cada renglón de
    venta lo guarda (lo completa la base, migración 20261221140000). El valor
    del stock, en cambio, va con el costo de hoy.
  · Un producto sin costo cargado no entra en el valor a costo ni en el
    margen. Nunca se lo cuenta como cero: se lo cuenta aparte y se dice
    cuántos son, para que nadie lea un total más bajo sin saber por qué.
  ─────────────────────────────────────────────────────────────
*/

const n = (x: unknown) => Number(x ?? 0)
const nulo = (x: unknown) => (x === null || x === undefined ? null : Number(x))

/* ═══════════════════════ La mercadería ═══════════════════════ */

export interface ProductoEnStock {
  id: string
  codigo: string
  nombre: string
  categoria: string | null
  rubro_arca_id: number | null
  proveedor: string | null
  cantidad: number
  costo: number | null
  precio: number | null
  ultima_venta: string | null
  ultima_entrada: string | null
}

export interface ValorDeDeposito {
  nombre: string
  principal: boolean
  unidades: number
  valor_costo: number
  valor_venta: number
  sin_costo: number
}

export interface Mercaderia {
  hoy: string
  primera_venta: string | null
  productos: ProductoEnStock[]
  depositos: ValorDeDeposito[]
}

export async function obtenerMercaderia(): Promise<Mercaderia> {
  const { data, error } = await supabase.rpc('reporte_mercaderia')
  if (error) throw new Error(error.message)
  const m = data as Mercaderia
  return {
    hoy: m.hoy,
    primera_venta: m.primera_venta,
    productos: m.productos.map((p) => ({
      ...p,
      cantidad: n(p.cantidad),
      costo: nulo(p.costo),
      precio: nulo(p.precio),
    })),
    depositos: m.depositos.map((d) => ({
      ...d,
      unidades: n(d.unidades),
      valor_costo: n(d.valor_costo),
      valor_venta: n(d.valor_venta),
      sin_costo: n(d.sin_costo),
    })),
  }
}

export interface ValorDelStock {
  /** Productos con stock positivo. */
  productos: number
  unidades: number
  /** Lo que costó lo que hay, sólo de los productos con costo cargado. */
  valor_costo: number
  /** Lo que vale vendido a precio de lista, de todos los que tienen precio. */
  valor_venta: number
  /**
   * Lo que vale vendido, pero sólo de los que tienen costo. Contra este
   * se calcula la ganancia: restarle el costo al valor de venta de TODOS
   * daría una ganancia inflada por los productos que no tienen costo.
   */
  valor_venta_con_costo: number
  ganancia: number
  sin_costo: number
  sin_precio: number
  /** Stock en negativo: se vendió sin haber entrado. No suma, se avisa. */
  negativos: number
}

export function valorDelStock(productos: ProductoEnStock[]): ValorDelStock {
  const v: ValorDelStock = {
    productos: 0, unidades: 0, valor_costo: 0, valor_venta: 0, valor_venta_con_costo: 0,
    ganancia: 0, sin_costo: 0, sin_precio: 0, negativos: 0,
  }
  for (const p of productos) {
    if (p.cantidad < 0) {
      v.negativos++
      continue
    }
    if (p.cantidad === 0) continue
    v.productos++
    v.unidades += p.cantidad
    if (p.precio !== null) v.valor_venta += p.cantidad * p.precio
    else v.sin_precio++
    if (p.costo !== null) {
      v.valor_costo += p.cantidad * p.costo
      if (p.precio !== null) v.valor_venta_con_costo += p.cantidad * p.precio
    } else {
      v.sin_costo++
    }
  }
  v.ganancia = v.valor_venta_con_costo - v.valor_costo
  return v
}

export type CorteDeStock = 'categoria' | 'proveedor' | 'rubro'

export const CORTES_DE_STOCK: Record<CorteDeStock, string> = {
  categoria: 'Categoría',
  proveedor: 'Proveedor',
  rubro: 'Rubro ARCA',
}

export interface FilaDeValor {
  nombre: string
  productos: number
  unidades: number
  valor_costo: number
  valor_venta: number
  sin_costo: number
}

export function valorPor(
  productos: ProductoEnStock[],
  corte: CorteDeStock,
  rubros: Rubro[] = [],
): FilaDeValor[] {
  const nombreDeRubro = new Map(rubros.map((r) => [r.id, r.descripcion]))
  const grupos = new Map<string, FilaDeValor>()
  for (const p of productos) {
    if (p.cantidad <= 0) continue
    const nombre =
      corte === 'categoria'
        ? p.categoria ?? 'Sin categoría'
        : corte === 'proveedor'
          ? p.proveedor ?? 'Sin proveedor'
          : p.rubro_arca_id === null
            ? SIN_RUBRO
            : nombreDeRubro.get(p.rubro_arca_id) ?? String(p.rubro_arca_id)
    const g = grupos.get(nombre) ?? {
      nombre, productos: 0, unidades: 0, valor_costo: 0, valor_venta: 0, sin_costo: 0,
    }
    g.productos++
    g.unidades += p.cantidad
    if (p.precio !== null) g.valor_venta += p.cantidad * p.precio
    if (p.costo !== null) g.valor_costo += p.cantidad * p.costo
    else g.sin_costo++
    grupos.set(nombre, g)
  }
  return [...grupos.values()].sort((a, b) => b.valor_venta - a.valor_venta)
}

/* ─── La mercadería parada ─── */

export const DIAS_PARADA = [60, 90, 180] as const

const diasEntre = (desde: string, hasta: string) =>
  Math.round(
    (Date.UTC(...partes(hasta)) - Date.UTC(...partes(desde))) / 86_400_000,
  )

function partes(f: string): [number, number, number] {
  const [a, m, d] = f.slice(0, 10).split('-').map(Number)
  return [a, m - 1, d]
}

/*
  Cuántos días lleva quieto un producto: desde lo último que pasó, la
  última venta o la última vez que entró mercadería nueva. Uno que
  llegó la semana pasada no está parado aunque nunca se haya vendido.

  Si no hay ni venta ni entrada registrada, se cuenta desde la primera
  venta del sistema: antes de eso no hay forma de saber. Por eso la
  pantalla dice «sin ventas desde el 13/08» y no «nunca se vendió».
*/
export function diasQuieto(
  p: Pick<ProductoEnStock, 'ultima_venta' | 'ultima_entrada'>,
  hoy: string,
  primeraVenta: string | null,
): number | null {
  const fechas = [p.ultima_venta, p.ultima_entrada].filter((f): f is string => !!f)
  const desde = fechas.length > 0 ? fechas.sort().at(-1)! : primeraVenta
  if (!desde) return null
  return Math.max(0, diasEntre(desde, hoy))
}

export interface ProductoParado extends ProductoEnStock {
  dias: number
  /** A costo si lo tiene; si no, a precio de venta. `a_costo` dice cuál. */
  valor: number
  a_costo: boolean
}

export function mercaderiaParada(m: Mercaderia, dias: number): ProductoParado[] {
  const filas: ProductoParado[] = []
  for (const p of m.productos) {
    if (p.cantidad <= 0) continue
    const d = diasQuieto(p, m.hoy, m.primera_venta)
    if (d === null || d < dias) continue
    const a_costo = p.costo !== null
    filas.push({
      ...p,
      dias: d,
      a_costo,
      valor: p.cantidad * (p.costo ?? p.precio ?? 0),
    })
  }
  return filas.sort((a, b) => b.valor - a.valor)
}

export function totalesParada(filas: ProductoParado[]) {
  let a_costo = 0
  let a_precio = 0
  for (const f of filas) {
    if (f.costo !== null) a_costo += f.cantidad * f.costo
    if (f.precio !== null) a_precio += f.cantidad * f.precio
  }
  return { productos: filas.length, a_costo, a_precio }
}

/* ═══════════════════════ Las ventas ═══════════════════════ */

export type Canal = 'local' | 'online' | 'mayorista'

export const CANALES: Record<Canal, string> = {
  local: 'Local',
  online: 'Online',
  mayorista: 'Mayorista',
}

export interface LineaVendida {
  producto_id: string | null
  codigo: string | null
  descripcion: string
  categoria: string | null
  rubro_arca_id: number | null
  canal: Canal
  facturado: boolean
  /** Ya con las devoluciones restadas. */
  cantidad: number
  /** Con IVA, como se cobró. */
  importe: number
  /** Sin IVA, alícuota por alícuota. */
  neto: number
  /** Costo unitario del día de la venta, con IVA. */
  costo: number | null
}

export interface VentasDeCanal {
  canal: Canal
  ventas: number
  vendido: number
  devuelto: number
}

export interface Rubro {
  id: number
  descripcion: string
}

export interface VentasDelPeriodo {
  lineas: LineaVendida[]
  canales: VentasDeCanal[]
  rubros: Rubro[]
}

export async function obtenerVentas(desde: string, hasta: string): Promise<VentasDelPeriodo> {
  const { data, error } = await supabase.rpc('reporte_ventas', { p_desde: desde, p_hasta: hasta })
  if (error) throw new Error(error.message)
  const v = data as VentasDelPeriodo
  return {
    lineas: v.lineas.map((l) => ({
      ...l,
      cantidad: n(l.cantidad),
      importe: n(l.importe),
      neto: n(l.neto),
      costo: nulo(l.costo),
    })),
    canales: v.canales.map((c) => ({
      ...c,
      ventas: n(c.ventas),
      vendido: n(c.vendido),
      devuelto: n(c.devuelto),
    })),
    rubros: v.rubros.map((r) => ({ id: n(r.id), descripcion: r.descripcion })),
  }
}

export async function obtenerRubros(): Promise<Rubro[]> {
  const { data, error } = await supabase.from('rubro_arca').select('id, descripcion').order('orden')
  if (error) throw new Error(error.message)
  return (data ?? []).map((r) => ({ id: Number(r.id), descripcion: String(r.descripcion) }))
}

/* ─── Por rubro de ARCA ─── */

export const SIN_RUBRO = 'Sin rubro cargado'

export interface FilaDeRubro {
  id: number | null
  descripcion: string
  importe: number
  neto: number
  iva: number
  facturado: number
  sin_factura: number
}

export function ventasPorRubro(lineas: LineaVendida[], rubros: Rubro[]): FilaDeRubro[] {
  const nombre = new Map(rubros.map((r) => [r.id, r.descripcion]))
  const grupos = new Map<number | null, FilaDeRubro>()
  for (const l of lineas) {
    const id = l.rubro_arca_id
    const g = grupos.get(id) ?? {
      id,
      descripcion: id === null ? SIN_RUBRO : nombre.get(id) ?? String(id),
      importe: 0, neto: 0, iva: 0, facturado: 0, sin_factura: 0,
    }
    g.importe += l.importe
    g.neto += l.neto
    if (l.facturado) g.facturado += l.importe
    else g.sin_factura += l.importe
    grupos.set(id, g)
  }
  return [...grupos.values()]
    .map((g) => ({ ...g, iva: g.importe - g.neto }))
    // «Sin rubro» va al final aunque sea lo más grande: es lo que falta
    // clasificar, no una actividad.
    .sort((a, b) => (a.id === null ? 1 : b.id === null ? -1 : b.importe - a.importe))
}

/* ─── Las dos partes del negocio ─── */

/*
  Reportes es de la veterinaria (el local y la tienda online) y Mayorista →
  Estadísticas, del mayorista (pedido de Gross, 22/12): un pedido mayorista
  vale más de diez ventas del mostrador y mezclados desvirtúan el ticket
  promedio y los horarios. Es del mayorista la venta que salió de un pedido
  mayorista; la base usa el mismo criterio (`app.venta_es_de`).
*/
export type Parte = 'veterinaria' | 'mayorista'

export const CANALES_DE: Record<Parte, readonly Canal[]> = {
  veterinaria: ['local', 'online'],
  mayorista: ['mayorista'],
}

/** Para que cada parte recuerde su orden y su página, y baje su propio archivo. */
export const sufijo = (parte: Parte) => (parte === 'mayorista' ? '-mayorista' : '')

/** Sólo los renglones y los totales de esa parte. */
export function ventasDeLaParte(v: VentasDelPeriodo, parte: Parte): VentasDelPeriodo {
  const suyo = (c: Canal) => CANALES_DE[parte].includes(c)
  return { ...v, lineas: v.lineas.filter((l) => suyo(l.canal)), canales: v.canales.filter((c) => suyo(c.canal)) }
}

/** La planilla, diciendo de qué parte son los números. */
export function listadoDeLaParte(l: Listado, parte: Parte): Listado {
  const aviso = parte === 'mayorista' ? 'Sólo las ventas del mayorista.' : 'Sólo la veterinaria (el local y la tienda online), sin el mayorista.'
  const [titulo, ...resto] = l.antes ?? []
  return { ...l, antes: titulo === undefined ? [aviso, ''] : [titulo, aviso, ...resto] }
}

/* ─── Por canal ─── */

export interface FilaDeCanal {
  canal: Canal
  nombre: string
  ventas: number
  vendido: number
  devuelto: number
  neto: number
  /** Lo cobrado dividido por la cantidad de ventas. `null` sin ventas. */
  ticket: number | null
  /** Qué parte del total es este canal, de 0 a 100. */
  parte: number
}

export function ventasPorCanal(canales: VentasDeCanal[], cuales: readonly Canal[] = CANALES_DE.veterinaria): FilaDeCanal[] {
  const filas = cuales.map((canal) => {
    const c = canales.find((x) => x.canal === canal)
    const ventas = c?.ventas ?? 0
    const vendido = c?.vendido ?? 0
    const devuelto = c?.devuelto ?? 0
    return {
      canal,
      nombre: CANALES[canal],
      ventas,
      vendido,
      devuelto,
      neto: vendido - devuelto,
      ticket: ventas > 0 ? vendido / ventas : null,
      parte: 0,
    }
  })
  const total = filas.reduce((s, f) => s + f.neto, 0)
  for (const f of filas) f.parte = total > 0 ? (f.neto / total) * 100 : 0
  return filas
}

export interface ProductoVendido {
  producto_id: string | null
  codigo: string | null
  descripcion: string
  cantidad: number
  importe: number
}

export function masVendidos(lineas: LineaVendida[], canal: Canal | null, cuantos = 10): ProductoVendido[] {
  const grupos = new Map<string, ProductoVendido>()
  for (const l of lineas) {
    if (canal && l.canal !== canal) continue
    const clave = l.producto_id ?? `libre:${l.descripcion}`
    const g = grupos.get(clave) ?? {
      producto_id: l.producto_id, codigo: l.codigo, descripcion: l.descripcion, cantidad: 0, importe: 0,
    }
    g.cantidad += l.cantidad
    g.importe += l.importe
    grupos.set(clave, g)
  }
  return [...grupos.values()]
    .filter((g) => g.importe > 0)
    .sort((a, b) => b.importe - a.importe)
    .slice(0, cuantos)
}

/* ─── El margen ─── */

export type CorteDeMargen = 'producto' | 'categoria' | 'rubro'

export const CORTES_DE_MARGEN: Record<CorteDeMargen, string> = {
  producto: 'Producto',
  categoria: 'Categoría',
  rubro: 'Rubro ARCA',
}

export interface FilaDeMargen {
  nombre: string
  codigo: string | null
  cantidad: number
  vendido: number
  costo: number
  margen: number
  /** De cada $100 vendidos, cuántos quedan. `null` si no se vendió nada. */
  porcentaje: number | null
}

export interface Margen {
  filas: FilaDeMargen[]
  total: FilaDeMargen
  /** Lo vendido de productos SIN costo: queda afuera del margen. */
  sin_costo: number
  /** Qué parte de lo vendido tiene costo y entra en la cuenta, de 0 a 100. */
  cobertura: number
}

const porcentajeDe = (margen: number, vendido: number) =>
  vendido > 0 ? (margen / vendido) * 100 : null

export function margen(lineas: LineaVendida[], corte: CorteDeMargen, rubros: Rubro[] = []): Margen {
  const nombreDeRubro = new Map(rubros.map((r) => [r.id, r.descripcion]))
  const grupos = new Map<string, FilaDeMargen>()
  let sin_costo = 0
  let todo = 0

  for (const l of lineas) {
    todo += l.importe
    if (l.costo === null) {
      sin_costo += l.importe
      continue
    }
    const [clave, nombre, codigo] =
      corte === 'producto'
        ? [l.producto_id ?? l.descripcion, l.descripcion, l.codigo]
        : corte === 'categoria'
          ? [l.categoria ?? '', l.categoria ?? 'Sin categoría', null]
          : [
              String(l.rubro_arca_id),
              l.rubro_arca_id === null ? SIN_RUBRO : nombreDeRubro.get(l.rubro_arca_id) ?? String(l.rubro_arca_id),
              null,
            ]
    const g = grupos.get(clave) ?? {
      nombre, codigo, cantidad: 0, vendido: 0, costo: 0, margen: 0, porcentaje: null,
    }
    g.cantidad += l.cantidad
    g.vendido += l.importe
    g.costo += l.cantidad * l.costo
    grupos.set(clave, g)
  }

  const filas = [...grupos.values()]
    .map((g) => {
      const m = g.vendido - g.costo
      return { ...g, margen: m, porcentaje: porcentajeDe(m, g.vendido) }
    })
    .sort((a, b) => b.margen - a.margen)

  const vendido = filas.reduce((s, f) => s + f.vendido, 0)
  const costo = filas.reduce((s, f) => s + f.costo, 0)
  return {
    filas,
    total: {
      nombre: 'Total', codigo: null,
      cantidad: filas.reduce((s, f) => s + f.cantidad, 0),
      vendido, costo, margen: vendido - costo,
      porcentaje: porcentajeDe(vendido - costo, vendido),
    },
    sin_costo,
    cobertura: todo > 0 ? ((todo - sin_costo) / todo) * 100 : 0,
  }
}

/* ═══════════════════════ El período ═══════════════════════ */

export type Periodo = 'este_mes' | 'mes_pasado' | 'tres_meses' | 'este_anio'

export const PERIODOS: Record<Periodo, string> = {
  este_mes: 'Este mes',
  mes_pasado: 'Mes pasado',
  tres_meses: 'Últimos 3 meses',
  este_anio: 'Este año',
}

const primeroDe = (anio: number, mes: number) =>
  new Date(Date.UTC(anio, mes - 1, 1)).toISOString().slice(0, 10)

/** Desde y hasta, en días de Oberá. El mes pasado termina su último día; los demás, hoy. */
export function rangoDe(p: Periodo, hoy: string): { desde: string; hasta: string } {
  const [a, m] = hoy.split('-').map(Number)
  switch (p) {
    case 'este_mes':
      return { desde: primeroDe(a, m), hasta: hoy }
    case 'mes_pasado':
      return { desde: primeroDe(a, m - 1), hasta: sumarDias(primeroDe(a, m), -1) }
    case 'tres_meses':
      return { desde: primeroDe(a, m - 2), hasta: hoy }
    case 'este_anio':
      return { desde: `${a}-01-01`, hasta: hoy }
  }
}

/* ═══════════════════════ Los Excel ═══════════════════════ */

type Columna<T> = ColumnaDeListado & { valor: (f: T) => Celda }

function listado<T>(filas: T[], columnas: Columna<T>[], antes: string[] = [], total?: T): Listado {
  const cuerpo = filas.map((f) => columnas.map((c) => c.valor(f)))
  if (total) cuerpo.push(columnas.map((c) => c.valor(total)))
  return {
    antes,
    columnas: columnas.map(({ titulo, tipo, ancho }) => ({ titulo, tipo, ancho })),
    filas: cuerpo,
    resaltadas: total ? [cuerpo.length - 1] : [],
  }
}

const redondo = (x: number) => Math.round(x * 100) / 100

export function stockAListado(productos: ProductoEnStock[], rubros: Rubro[]): Listado {
  const rubro = new Map(rubros.map((r) => [r.id, r.descripcion]))
  return listado(
    productos.filter((p) => p.cantidad > 0),
    [
      { titulo: 'Código', valor: (p) => p.codigo },
      { titulo: 'Producto', ancho: 40, valor: (p) => p.nombre },
      { titulo: 'Categoría', ancho: 20, valor: (p) => p.categoria },
      { titulo: 'Proveedor', ancho: 20, valor: (p) => p.proveedor },
      { titulo: 'Rubro ARCA', ancho: 30, valor: (p) => (p.rubro_arca_id === null ? null : rubro.get(p.rubro_arca_id) ?? null) },
      { titulo: 'Cantidad', tipo: 'numero', valor: (p) => p.cantidad },
      { titulo: 'Costo (con IVA)', tipo: 'importe', valor: (p) => p.costo },
      { titulo: 'Precio', tipo: 'importe', valor: (p) => p.precio },
      { titulo: 'Valor a costo', tipo: 'importe', valor: (p) => (p.costo === null ? null : redondo(p.cantidad * p.costo)) },
      { titulo: 'Valor a precio', tipo: 'importe', valor: (p) => (p.precio === null ? null : redondo(p.cantidad * p.precio)) },
    ],
  )
}

export function paradaAListado(filas: ProductoParado[], dias: number): Listado {
  return listado(
    filas,
    [
      { titulo: 'Código', valor: (p) => p.codigo },
      { titulo: 'Producto', ancho: 40, valor: (p) => p.nombre },
      { titulo: 'Proveedor', ancho: 20, valor: (p) => p.proveedor },
      { titulo: 'Cantidad', tipo: 'numero', valor: (p) => p.cantidad },
      { titulo: 'Días quieto', tipo: 'numero', valor: (p) => p.dias },
      { titulo: 'Última venta', tipo: 'fecha', valor: (p) => p.ultima_venta },
      { titulo: 'Última entrada', tipo: 'fecha', valor: (p) => p.ultima_entrada },
      { titulo: 'Valor a costo', tipo: 'importe', valor: (p) => (p.costo === null ? null : redondo(p.cantidad * p.costo)) },
      { titulo: 'Valor a precio', tipo: 'importe', valor: (p) => (p.precio === null ? null : redondo(p.cantidad * p.precio)) },
    ],
    [`Mercadería sin movimiento hace ${dias} días o más`, ''],
  )
}

export function rubrosAListado(filas: FilaDeRubro[], desde: string, hasta: string): Listado {
  const suma = (k: keyof FilaDeRubro) => filas.reduce((s, f) => s + Number(f[k] ?? 0), 0)
  const total: FilaDeRubro = {
    id: null, descripcion: 'Total',
    importe: suma('importe'), neto: suma('neto'), iva: suma('iva'),
    facturado: suma('facturado'), sin_factura: suma('sin_factura'),
  }
  return listado(
    filas,
    [
      { titulo: 'Código de actividad', valor: (f) => (f === total ? null : f.id === null ? null : String(f.id)) },
      { titulo: 'Rubro', ancho: 50, valor: (f) => f.descripcion },
      { titulo: 'Neto sin IVA', tipo: 'importe', valor: (f) => redondo(f.neto) },
      { titulo: 'IVA', tipo: 'importe', valor: (f) => redondo(f.iva) },
      { titulo: 'Total con IVA', tipo: 'importe', valor: (f) => redondo(f.importe) },
      { titulo: 'Con factura', tipo: 'importe', valor: (f) => redondo(f.facturado) },
      { titulo: 'Sin factura', tipo: 'importe', valor: (f) => redondo(f.sin_factura) },
    ],
    [`Ventas por rubro de ARCA, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`, 'Devoluciones ya restadas.', ''],
    total,
  )
}

export function margenAListado(m: Margen, corte: CorteDeMargen, desde: string, hasta: string): Listado {
  return listado(
    m.filas,
    [
      ...(corte === 'producto' ? [{ titulo: 'Código', valor: (f: FilaDeMargen) => f.codigo } as Columna<FilaDeMargen>] : []),
      { titulo: CORTES_DE_MARGEN[corte], ancho: 40, valor: (f) => f.nombre },
      { titulo: 'Cantidad', tipo: 'numero', valor: (f) => f.cantidad },
      { titulo: 'Vendido', tipo: 'importe', valor: (f) => redondo(f.vendido) },
      { titulo: 'Costo', tipo: 'importe', valor: (f) => redondo(f.costo) },
      { titulo: 'Margen', tipo: 'importe', valor: (f) => redondo(f.margen) },
      { titulo: 'Margen %', tipo: 'numero', valor: (f) => (f.porcentaje === null ? null : Math.round(f.porcentaje * 10) / 10) },
    ],
    [
      `Margen del ${fechaCorta(desde)} al ${fechaCorta(hasta)}, con el costo del día de cada venta`,
      'Importes con IVA. Sólo productos con costo cargado.',
      '',
    ],
    m.total,
  )
}

/** «2026-11-23» → «23/11/2026». */
export function fechaCorta(f: string): string {
  const [a, m, d] = f.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

/* ═══════════════════════ La comparación ═══════════════════════ */

const ultimoDelMes = (anio: number, mes: number) =>
  new Date(Date.UTC(anio, mes, 0)).toISOString().slice(0, 10)

/*
  Contra qué período se compara uno elegido (pedido del 21/12).

  Si el período empieza el 1 de un mes, se corre la misma cantidad de
  meses hacia atrás: «este mes» (1 al 21 de diciembre) se compara con el
  1 al 21 de noviembre; el mes pasado entero, con el mes anterior entero
  (aunque tenga otra cantidad de días); «este año», con el mismo tramo
  del año pasado. Así se compara un mes con un mes y no con «los 21 días
  de antes», que cruzarían dos meses.

  Cualquier otro rango se compara con los mismos días justo antes: del
  15 al 21 de diciembre, contra el 8 al 14.
*/
export function periodoAnterior(desde: string, hasta: string): { desde: string; hasta: string } {
  const [a1, m1, d1] = desde.split('-').map(Number)
  const [a2, m2, d2] = hasta.split('-').map(Number)
  if (d1 === 1) {
    const meses = (a2 - a1) * 12 + (m2 - m1) + 1
    const nuevoDesde = primeroDe(a1, m1 - meses)
    const [na, nm] = nuevoDesde.split('-').map(Number)
    const hastaMes = nm + (m2 - m1) + (a2 - a1) * 12
    const fin = ultimoDelMes(na, hastaMes)
    // Si el período termina el último día de su mes, el anterior también.
    const terminaElUltimo = hasta === ultimoDelMes(a2, m2)
    const dia = Math.min(d2, Number(fin.slice(8, 10)))
    const nuevoHasta = terminaElUltimo ? fin : `${fin.slice(0, 8)}${String(dia).padStart(2, '0')}`
    return { desde: nuevoDesde, hasta: nuevoHasta }
  }
  const largo = diasEntre(desde, hasta) + 1
  return { desde: sumarDias(desde, -largo), hasta: sumarDias(desde, -1) }
}

export interface TotalDelPeriodo {
  ventas: number
  /** Lo cobrado menos lo devuelto. */
  neto: number
  /** Lo cobrado dividido por la cantidad de ventas. `null` sin ventas. */
  ticket: number | null
}

export function totalDelPeriodo(canales: VentasDeCanal[]): TotalDelPeriodo {
  let ventas = 0
  let vendido = 0
  let devuelto = 0
  for (const c of canales) {
    ventas += c.ventas
    vendido += c.vendido
    devuelto += c.devuelto
  }
  return { ventas, neto: vendido - devuelto, ticket: ventas > 0 ? vendido / ventas : null }
}

/*
  Si el período anterior empieza antes de que se usara el sistema, sus
  números están incompletos y un porcentaje contra ellos mentiría: «+300%»
  sólo porque antes no se cargaba nada. En ese caso no se compara.
*/
export function anteriorCompleto(anterior: { desde: string }, primeraVenta: string | null): boolean {
  return primeraVenta !== null && anterior.desde >= primeraVenta.slice(0, 10)
}

/* ═══════════════════════ Cuánto dura el stock ═══════════════════════ */

/** Contra cuántos días de venta se mide el ritmo (elegido el 21/12). */
export const DIAS_DE_RITMO = 60

export const PLAZOS_DE_STOCK = [7, 15, 30] as const

export interface DuracionDeStock {
  id: string
  codigo: string
  nombre: string
  proveedor: string | null
  /** Stock de hoy. En cero o negativo, el producto ya se terminó. */
  cantidad: number
  /** Lo vendido en los días medidos, con las devoluciones restadas. */
  vendido: number
  /** Unidades por día. */
  por_dia: number
  /** Para cuántos días alcanza lo que hay. 0 si ya no hay. */
  alcanza: number
}

/*
  Para cuántos días alcanza el stock de cada producto, al ritmo de venta
  de los últimos 60 días.

  **El ritmo se divide por los días que de verdad hubo ventas cargadas.**
  El sistema se usa desde el 25/11: si el 21/12 se dividiera lo vendido
  por 60, cada producto parecería venderse a menos de la mitad de lo que
  se vende y el stock «alcanzaría» para el doble. Mientras no haya 60
  días de historia, se cuenta desde la primera venta.

  Sólo entran los productos que se vendieron en esos días: uno sin
  ventas no «se termina nunca», está parado, y eso ya lo muestra la
  mercadería parada. Los que se vendieron y ya no tienen stock van
  primero, con 0 días: son los que hay que reponer ya.
*/
export function duracionDelStock(
  m: Mercaderia,
  lineas: LineaVendida[],
  ventana: number = DIAS_DE_RITMO,
): { filas: DuracionDeStock[]; dias: number } {
  const dias =
    m.primera_venta === null
      ? ventana
      : Math.max(1, Math.min(ventana, diasEntre(m.primera_venta, m.hoy) + 1))

  const vendido = new Map<string, { cantidad: number; codigo: string | null; descripcion: string }>()
  for (const l of lineas) {
    if (!l.producto_id) continue
    const v = vendido.get(l.producto_id) ?? { cantidad: 0, codigo: l.codigo, descripcion: l.descripcion }
    v.cantidad += l.cantidad
    vendido.set(l.producto_id, v)
  }

  /*
    La mercadería trae sólo los productos con stock distinto de cero. Uno
    que se vendió y quedó justo en cero no viene, y es el que más importa:
    se arma con lo que dice la venta y stock 0.
  */
  const enStock = new Map(m.productos.map((p) => [p.id, p]))
  const filas: DuracionDeStock[] = []
  for (const [id, v] of vendido) {
    if (v.cantidad <= 0) continue
    const p = enStock.get(id)
    const cantidad = p?.cantidad ?? 0
    const por_dia = v.cantidad / dias
    filas.push({
      id,
      codigo: p?.codigo ?? v.codigo ?? '',
      nombre: p?.nombre ?? v.descripcion,
      proveedor: p?.proveedor ?? null,
      cantidad,
      vendido: v.cantidad,
      por_dia,
      alcanza: cantidad <= 0 ? 0 : cantidad / por_dia,
    })
  }
  return { filas: filas.sort((a, b) => a.alcanza - b.alcanza || b.por_dia - a.por_dia), dias }
}

export function duracionAListado(filas: DuracionDeStock[], dias: number): Listado {
  return listado(
    filas,
    [
      { titulo: 'Código', valor: (p) => p.codigo },
      { titulo: 'Producto', ancho: 40, valor: (p) => p.nombre },
      { titulo: 'Proveedor', ancho: 20, valor: (p) => p.proveedor },
      { titulo: 'Stock', tipo: 'numero', valor: (p) => p.cantidad },
      { titulo: `Vendido en ${dias} días`, tipo: 'numero', valor: (p) => p.vendido },
      { titulo: 'Por día', tipo: 'numero', valor: (p) => Math.round(p.por_dia * 100) / 100 },
      { titulo: 'Alcanza para (días)', tipo: 'numero', valor: (p) => Math.floor(p.alcanza) },
    ],
    [`Para cuántos días alcanza el stock, al ritmo de venta de los últimos ${dias} días`, ''],
  )
}

/* ═══════════════════════ Las ventas día por día ═══════════════════════ */

export interface VentaDelDia {
  dia: string
  ventas: number
  /** Lo cobrado menos lo devuelto ese día. */
  neto: number
}

export async function obtenerVentasPorDia(desde: string, hasta: string, parte: Parte): Promise<VentaDelDia[]> {
  const { data, error } = await supabase.rpc('reporte_ventas_por_dia', { p_desde: desde, p_hasta: hasta, p_parte: parte })
  if (error) throw new Error(error.message)
  return ((data ?? []) as VentaDelDia[]).map((d) => ({ dia: String(d.dia), ventas: n(d.ventas), neto: n(d.neto) }))
}

/*
  Más de 31 días no entran como barras que se puedan tocar con el dedo en
  un celular: se juntan de a 7 días corridos desde el primero del período.
  No de lunes a domingo: así el período anterior se agrupa igual y cada
  barra se compara con un tramo del mismo largo (la última puede ser más
  corta, en los dos).
*/
export const DIAS_SIN_AGRUPAR = 31

export interface BarraDeVentas {
  /** Primer día del tramo. */
  desde: string
  hasta: string
  ventas: number
  neto: number
}

/** `agrupar`: lo decide el período elegido, y el anterior se agrupa igual aunque tenga otro largo. */
export function barrasDeVentas(dias: VentaDelDia[], agrupar = dias.length > DIAS_SIN_AGRUPAR): BarraDeVentas[] {
  if (!agrupar) {
    return dias.map((d) => ({ desde: d.dia, hasta: d.dia, ventas: d.ventas, neto: d.neto }))
  }
  const barras: BarraDeVentas[] = []
  dias.forEach((d, i) => {
    const ultima = barras.at(-1)
    if (!ultima || i % 7 === 0) barras.push({ desde: d.dia, hasta: d.dia, ventas: d.ventas, neto: d.neto })
    else {
      ultima.hasta = d.dia
      ultima.ventas += d.ventas
      ultima.neto += d.neto
    }
  })
  return barras
}

/* ═══════════════════════ Los clientes que dejaron de venir ═══════════════════════ */

export interface FrecuenciaDeCliente {
  cliente_id: string
  nombre: string
  telefono: string | null
  mayorista: boolean
  /** Días distintos en que compró: dos tickets el mismo día son una visita. */
  visitas: number
  primera: string
  ultima: string
  total: number
}

export interface FrecuenciaDeClientes {
  hoy: string
  primera_venta: string | null
  clientes: FrecuenciaDeCliente[]
}

export async function obtenerFrecuenciaDeClientes(parte: Parte): Promise<FrecuenciaDeClientes> {
  const { data, error } = await supabase.rpc('reporte_clientes_frecuencia', { p_parte: parte })
  if (error) throw new Error(error.message)
  const f = data as FrecuenciaDeClientes
  return {
    hoy: String(f.hoy),
    primera_venta: f.primera_venta ? String(f.primera_venta) : null,
    clientes: f.clientes.map((c) => ({ ...c, mayorista: !!c.mayorista, visitas: n(c.visitas), total: n(c.total) })),
  }
}

/** El criterio elegido el 21/12. */
export const CRITERIO_NO_VUELVE = { visitas: 3, veces: 2, minimo: 30 } as const

export interface ClienteQueNoVuelve extends FrecuenciaDeCliente {
  /** Cada cuántos días venía, en promedio. */
  cada: number
  /** Días desde la última compra. */
  sin_venir: number
}

/*
  Quién dejó de venir: cliente con nombre que compró en 3 días distintos
  o más y lleva sin comprar más del doble de lo que suele tardar en
  volver, y al menos 30 días. Uno que viene cada 10 días aparece a los
  30; uno que viene cada 25, a los 50.

  El que más compró, arriba: es el que más se extraña.
*/
export function clientesQueNoVuelven(f: FrecuenciaDeClientes, criterio = CRITERIO_NO_VUELVE): ClienteQueNoVuelve[] {
  const filas: ClienteQueNoVuelve[] = []
  for (const c of f.clientes) {
    if (c.visitas < criterio.visitas) continue
    const cada = diasEntre(c.primera, c.ultima) / (c.visitas - 1)
    const sin_venir = diasEntre(c.ultima, f.hoy)
    if (sin_venir < criterio.minimo || sin_venir <= cada * criterio.veces) continue
    filas.push({ ...c, cada, sin_venir })
  }
  return filas.sort((a, b) => b.total - a.total)
}

/*
  Cuántos días de historia hacen falta para que alguien pueda aparecer:
  tres visitas y después el mínimo sin venir. Antes de eso la lista vacía
  no quiere decir que todos vuelvan, y la pantalla lo dice.
*/
export function hayHistoriaSuficiente(f: Pick<FrecuenciaDeClientes, 'hoy' | 'primera_venta'>): boolean {
  return f.primera_venta !== null && diasEntre(f.primera_venta, f.hoy) >= 60
}

export function noVuelvenAListado(filas: ClienteQueNoVuelve[]): Listado {
  return listado(
    filas,
    [
      { titulo: 'Cliente', ancho: 40, valor: (c) => c.nombre },
      { titulo: 'Mayorista', valor: (c) => (c.mayorista ? 'Sí' : '') },
      { titulo: 'Teléfono', ancho: 18, valor: (c) => c.telefono },
      { titulo: 'Última compra', tipo: 'fecha', valor: (c) => c.ultima },
      { titulo: 'Venía cada (días)', tipo: 'numero', valor: (c) => Math.round(c.cada) },
      { titulo: 'Días sin venir', tipo: 'numero', valor: (c) => c.sin_venir },
      { titulo: 'Veces que vino', tipo: 'numero', valor: (c) => c.visitas },
      { titulo: 'Compró en total', tipo: 'importe', valor: (c) => redondo(c.total) },
    ],
    ['Clientes que dejaron de venir', 'Compraron 3 veces o más y llevan sin venir el doble de lo habitual, y al menos 30 días.', ''],
  )
}

/*
  ─── Los productos vendidos sin costo, para cargarlo ───
  El margen sólo cuenta lo vendido con costo, y hoy casi nada lo tiene.
  Pocos productos son la mayor parte de lo vendido, así que el listado va
  del que más vendió al que menos: cargando los primeros, el margen ya
  cubre casi todo. La planilla sale con los encabezados que Productos →
  Importar reconoce solos (Código, Nombre, Costo); las otras columnas son
  para orientarse y la importación no las toma.
*/

export interface VendidoSinCosto {
  producto_id: string
  codigo: string
  nombre: string
  cantidad: number
  vendido: number
}

export function vendidosSinCosto(lineas: LineaVendida[]): VendidoSinCosto[] {
  const porProducto = new Map<string, VendidoSinCosto>()
  for (const l of lineas) {
    if (l.costo !== null || !l.producto_id || !l.codigo) continue
    const p = porProducto.get(l.producto_id) ?? {
      producto_id: l.producto_id, codigo: l.codigo, nombre: l.descripcion, cantidad: 0, vendido: 0,
    }
    p.cantidad += l.cantidad
    p.vendido += l.importe
    porProducto.set(l.producto_id, p)
  }
  return [...porProducto.values()].filter((p) => p.vendido > 0).sort((a, b) => b.vendido - a.vendido)
}

/*
  Quedan sólo los productos activos que hoy siguen sin costo: uno pudo
  tenerlo cargado después de vender, y uno dado de baja, al importar la
  planilla, se volvería a crear como producto nuevo. Código y nombre van
  como están hoy en el producto, que es contra lo que compara la importación.
*/
export interface ProductoSinCostoHoy {
  id: string
  codigo: string
  nombre_interno: string
}

export function quedanSinCosto(filas: VendidoSinCosto[], hoy: ProductoSinCostoHoy[]): VendidoSinCosto[] {
  const porId = new Map(hoy.map((p) => [p.id, p]))
  return filas.flatMap((f) => {
    const p = porId.get(f.producto_id)
    return p ? [{ ...f, codigo: p.codigo, nombre: p.nombre_interno }] : []
  })
}

/** Se pregunta de a tandas para no armar un pedido demasiado largo. */
export async function sinCostoHoy(filas: VendidoSinCosto[]): Promise<VendidoSinCosto[]> {
  const hoy: ProductoSinCostoHoy[] = []
  for (let i = 0; i < filas.length; i += 150) {
    const ids = filas.slice(i, i + 150).map((f) => f.producto_id)
    const { data, error } = await supabase
      .from('producto')
      .select('id, codigo, nombre_interno')
      .in('id', ids)
      .is('eliminado_en', null)
      .or('costo.is.null,costo.lte.0')
    if (error) throw error
    hoy.push(...((data ?? []) as ProductoSinCostoHoy[]))
  }
  return quedanSinCosto(filas, hoy)
}

export function sinCostoAListado(filas: VendidoSinCosto[], desde: string, hasta: string): Listado {
  return listado(
    filas,
    [
      { titulo: 'Código', valor: (f) => f.codigo },
      { titulo: 'Nombre', ancho: 40, valor: (f) => f.nombre },
      { titulo: 'Costo', tipo: 'importe', valor: () => null },
      { titulo: 'Cantidad vendida', tipo: 'numero', valor: (f) => f.cantidad },
      { titulo: 'Vendido en el período', tipo: 'importe', valor: (f) => redondo(f.vendido) },
    ],
    [
      `Productos vendidos sin costo del ${fechaCorta(desde)} al ${fechaCorta(hasta)}, el que más vendió arriba`,
      'Completá la columna Costo: con IVA y de una sola unidad como las de «Cantidad vendida» (si se vende por kilo, el costo del kilo; no el de la bolsa).',
      'Empezá por arriba: los primeros son los que más pesan en lo vendido. Después subila en Productos → Importar, tildando sólo el costo.',
      '',
    ],
  )
}

/*
  ─── Lo que más pesa (el 80/20) ───
  Pocos productos hacen la mayor parte de lo vendido. Se ordenan del que
  más vendió al que menos y se cortan en tres grupos por lo acumulado:
  los que llegan al 80 % («los que mandan», no pueden faltar), los que
  llevan del 80 al 95 % y el resto («casi no se venden»: candidatos a no
  volver a comprar). Un producto entra en el grupo donde empieza: el que
  cruza el 80 % todavía es de los que mandan.
  Sólo productos del catálogo: un renglón sin producto (un concepto suelto)
  no se repone. Las devoluciones ya vienen restadas en las líneas.
*/

export type GrupoDePeso = 'mandan' | 'medio' | 'poco'

export const CORTES_DE_PESO = { mandan: 80, medio: 95 } as const

export const GRUPOS_DE_PESO: Record<GrupoDePeso, string> = {
  mandan: 'Los que mandan',
  medio: 'Los del medio',
  poco: 'Casi no se venden',
}

export interface ProductoConPeso {
  producto_id: string
  codigo: string | null
  nombre: string
  cantidad: number
  vendido: number
  /** Parte de lo vendido, en %. */
  parte: number
  /** Lo acumulado hasta este producto inclusive, en %. */
  acumulado: number
  grupo: GrupoDePeso
}

export function loQueMasPesa(lineas: LineaVendida[]): ProductoConPeso[] {
  const porProducto = new Map<string, { codigo: string | null; nombre: string; cantidad: number; vendido: number }>()
  for (const l of lineas) {
    if (!l.producto_id) continue
    const p = porProducto.get(l.producto_id) ?? { codigo: l.codigo, nombre: l.descripcion, cantidad: 0, vendido: 0 }
    p.cantidad += l.cantidad
    p.vendido += l.importe
    porProducto.set(l.producto_id, p)
  }
  const vendidos = [...porProducto.entries()]
    .filter(([, p]) => p.vendido > 0)
    .sort((a, b) => b[1].vendido - a[1].vendido || a[1].nombre.localeCompare(b[1].nombre, 'es'))
  const total = vendidos.reduce((s, [, p]) => s + p.vendido, 0)
  let antes = 0
  return vendidos.map(([producto_id, p]) => {
    const parte = (p.vendido / total) * 100
    const grupo: GrupoDePeso = antes < CORTES_DE_PESO.mandan ? 'mandan' : antes < CORTES_DE_PESO.medio ? 'medio' : 'poco'
    antes += parte
    return { producto_id, ...p, parte, acumulado: Math.min(antes, 100), grupo }
  })
}

export interface ResumenDePeso {
  grupo: GrupoDePeso
  productos: number
  vendido: number
  parte: number
}

export function resumenDePeso(filas: ProductoConPeso[]): ResumenDePeso[] {
  return (Object.keys(GRUPOS_DE_PESO) as GrupoDePeso[]).map((grupo) => {
    const del = filas.filter((f) => f.grupo === grupo)
    return {
      grupo,
      productos: del.length,
      vendido: del.reduce((s, f) => s + f.vendido, 0),
      parte: del.reduce((s, f) => s + f.parte, 0),
    }
  })
}

/** El stock de hoy de cada producto; el que no está en la mercadería tiene 0. */
export function stockDeHoy(m: Mercaderia): Map<string, number> {
  return new Map(m.productos.map((p) => [p.id, p.cantidad]))
}

export function pesoAListado(filas: ProductoConPeso[], stock: Map<string, number | 'baja'> | null, desde: string, hasta: string): Listado {
  return listado(
    filas,
    [
      { titulo: 'Código', valor: (f) => f.codigo },
      { titulo: 'Producto', ancho: 40, valor: (f) => f.nombre },
      { titulo: 'Grupo', ancho: 18, valor: (f) => GRUPOS_DE_PESO[f.grupo] },
      { titulo: 'Cantidad vendida', tipo: 'numero', valor: (f) => f.cantidad },
      { titulo: 'Vendido', tipo: 'importe', valor: (f) => redondo(f.vendido) },
      { titulo: 'Parte %', tipo: 'numero', valor: (f) => Math.round(f.parte * 100) / 100 },
      { titulo: 'Acumulado %', tipo: 'numero', valor: (f) => Math.round(f.acumulado * 10) / 10 },
      ...(stock ? [{ titulo: 'Stock hoy', tipo: 'numero', valor: (f: ProductoConPeso) => { const st = stock.get(f.producto_id) ?? 0; return st === 'baja' ? 'Dado de baja' : st } } as Columna<ProductoConPeso>] : []),
    ],
    [
      `Lo que más pesa en lo vendido, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`,
      `Los que mandan llegan al ${CORTES_DE_PESO.mandan} % de lo vendido; los del medio, al ${CORTES_DE_PESO.medio} %. Devoluciones ya restadas.`,
      '',
    ],
  )
}

/*
  Antes de avisar que un producto que manda «no tiene stock» hay que mirar
  dos cosas que la mercadería no dice:
  · el suelto (el kilo, la pastilla) sale de un envase cerrado: su propio
    stock suele estar en 0 aunque haya bolsas. Cuenta lo suyo más lo que
    queda en los envases cerrados por lo que trae cada uno;
  · un producto dado de baja no se repone: no es un faltante.
  Se pregunta sólo por los que la mercadería da sin stock, de a tandas.
*/
export interface DatoDeReposicion {
  id: string
  envase_id: string | null
  cantidad_por_envase: number | null
  eliminado_en: string | null
}

export async function obtenerDatosDeReposicion(ids: string[]): Promise<DatoDeReposicion[]> {
  const datos: DatoDeReposicion[] = []
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase
      .from('producto')
      .select('id, envase_id, cantidad_por_envase, eliminado_en')
      .in('id', ids.slice(i, i + 150))
    if (error) throw error
    datos.push(...((data ?? []) as DatoDeReposicion[]))
  }
  return datos
}

/** El stock para reponer: con los envases cerrados de los sueltos, y 'baja' para los dados de baja. */
export function stockParaReponer(stock: Map<string, number>, datos: DatoDeReposicion[]): Map<string, number | 'baja'> {
  const r = new Map<string, number | 'baja'>(stock)
  for (const d of datos) {
    if (d.eliminado_en) r.set(d.id, 'baja')
    else if (d.envase_id && d.cantidad_por_envase) {
      r.set(d.id, (stock.get(d.id) ?? 0) + Math.max(0, stock.get(d.envase_id) ?? 0) * d.cantidad_por_envase)
    }
  }
  return r
}

/*
  ─── Cómo pagan ───
  Cuánto entró por cada medio de pago (función reporte_medios_de_pago,
  migración 20261221150000). Lo vendido a cuenta corriente o fiado no es
  plata que entró: va aparte, y lo que se cobró después con recibo, también.
*/

export interface MedioDelPeriodo {
  id: string
  nombre: string
  tipo: string
  ventas: number
  importe: number
  en_cuotas: number
  importe_en_cuotas: number
  recibos: number
  cobrado: number
}

export interface MediosDePago {
  medios: MedioDelPeriodo[]
  devuelto: number
}

export async function obtenerMediosDePago(desde: string, hasta: string, parte: Parte): Promise<MediosDePago> {
  const { data, error } = await supabase.rpc('reporte_medios_de_pago', { p_desde: desde, p_hasta: hasta, p_parte: parte })
  if (error) throw new Error(error.message)
  const d = data as MediosDePago
  return {
    medios: d.medios.map((m) => ({
      ...m,
      ventas: Number(m.ventas),
      importe: Number(m.importe),
      en_cuotas: Number(m.en_cuotas),
      importe_en_cuotas: Number(m.importe_en_cuotas),
      recibos: Number(m.recibos),
      cobrado: Number(m.cobrado),
    })),
    devuelto: Number(d.devuelto),
  }
}

/** Los medios que no son plata que entra: se cobran después. */
export const TIPOS_A_CUENTA = ['cuenta_corriente', 'fiado']

export const esACuenta = (m: { tipo: string }) => TIPOS_A_CUENTA.includes(m.tipo)

export interface ResumenDeMedios {
  /** Pagos de las ventas, todos los medios. */
  vendido: number
  /** Lo que entró en el momento de la venta. */
  entro: number
  /** Lo que quedó a cuenta corriente o fiado. */
  a_cuenta: number
  /** Lo que entró con recibo (cobros de cuenta corriente, en general). */
  cobrado: number
  en_cuotas: number
  importe_en_cuotas: number
}

export function resumenDeMedios(m: MediosDePago): ResumenDeMedios {
  const r: ResumenDeMedios = { vendido: 0, entro: 0, a_cuenta: 0, cobrado: 0, en_cuotas: 0, importe_en_cuotas: 0 }
  for (const x of m.medios) {
    r.vendido += x.importe
    if (esACuenta(x)) r.a_cuenta += x.importe
    else r.entro += x.importe
    r.cobrado += x.cobrado
    r.en_cuotas += x.en_cuotas
    r.importe_en_cuotas += x.importe_en_cuotas
  }
  return r
}

export interface FilaDeMedio extends MedioDelPeriodo {
  /** Parte de lo vendido en el período, en %. */
  parte: number
  a_cuenta: boolean
}

export function filasDeMedios(m: MediosDePago): FilaDeMedio[] {
  const vendido = m.medios.reduce((s, x) => s + x.importe, 0)
  return m.medios
    .map((x) => ({ ...x, parte: vendido > 0 ? (x.importe / vendido) * 100 : 0, a_cuenta: esACuenta(x) }))
    .sort((a, b) => b.importe - a.importe || b.cobrado - a.cobrado)
}

export function mediosAListado(filas: FilaDeMedio[], devuelto: number, desde: string, hasta: string): Listado {
  return listado(
    filas,
    [
      { titulo: 'Medio de pago', ancho: 24, valor: (f) => f.nombre },
      { titulo: 'Ventas', tipo: 'numero', valor: (f) => f.ventas },
      { titulo: 'Vendido', tipo: 'importe', valor: (f) => redondo(f.importe) },
      { titulo: '% de lo vendido', tipo: 'numero', valor: (f) => Math.round(f.parte * 10) / 10 },
      { titulo: 'En cuotas', tipo: 'importe', valor: (f) => (f.importe_en_cuotas ? redondo(f.importe_en_cuotas) : null) },
      { titulo: 'Cobrado después (con recibo)', tipo: 'importe', valor: (f) => (f.cobrado ? redondo(f.cobrado) : null) },
      { titulo: 'Se cobra después', valor: (f) => (f.a_cuenta ? 'Sí' : null) },
    ],
    [
      `Cómo pagan, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`,
      `Vendido: lo que se pagó con cada medio al vender. Cobrado después: con qué medio pagaron las cuentas (puede ser de ventas de antes).${
        devuelto > 0 ? ` Devuelto en el período: ${devuelto.toLocaleString('es-AR', { style: 'currency', currency: 'ARS' })}; no se sabe con qué medio.` : ''
      }`,
      '',
    ],
  )
}

/*
  ─── Cuándo hay movimiento ───
  Ventas y plata por día de la semana y hora (función reporte_ventas_por_hora,
  migración 20261221160000). Se muestra el promedio por día: un período de
  diez días tiene dos lunes y un domingo, y sin promediar el lunes ganaría
  siempre.
*/

export type CanalDeHora = 'local' | 'online' | 'mayorista'

export interface VentaPorHora {
  canal: CanalDeHora
  /** 1 lunes … 7 domingo. */
  dia: number
  hora: number
  ventas: number
  vendido: number
}

export async function obtenerVentasPorHora(desde: string, hasta: string): Promise<VentaPorHora[]> {
  const { data, error } = await supabase.rpc('reporte_ventas_por_hora', { p_desde: desde, p_hasta: hasta })
  if (error) throw new Error(error.message)
  return ((data ?? []) as VentaPorHora[]).map((h) => ({
    ...h,
    dia: Number(h.dia),
    hora: Number(h.hora),
    ventas: Number(h.ventas),
    vendido: Number(h.vendido),
  }))
}

/** Cuántos lunes, martes… hay en el período (índice 0 = lunes). */
export function diasDelPeriodo(desde: string, hasta: string): number[] {
  const cuenta = [0, 0, 0, 0, 0, 0, 0]
  const a = Date.parse(`${desde}T00:00:00Z`)
  const b = Date.parse(`${hasta}T00:00:00Z`)
  if (!(a <= b)) return cuenta
  const total = Math.round((b - a) / 86_400_000) + 1
  // getUTCDay: 0 domingo … 6 sábado; se pasa a 0 lunes … 6 domingo.
  const primero = (new Date(a).getUTCDay() + 6) % 7
  for (let i = 0; i < 7; i++) cuenta[(primero + i) % 7] = Math.floor(total / 7) + (i < total % 7 ? 1 : 0)
  return cuenta
}

export type MedidaDeHora = 'ventas' | 'vendido'

export interface MapaDelLocal {
  /** Los días con alguna venta (1 lunes … 7 domingo). */
  dias: number[]
  /** De la primera a la última hora con ventas. */
  horas: number[]
  /** Promedio por día: [día − 1][índice de hora]. */
  valores: number[][]
  maximo: number
  /** Por día de la semana, promedio por día. Índice 0 = lunes. */
  porDia: { dia: number; ventas: number; vendido: number; ticket: number | null }[]
  /** La franja más fuerte. */
  mejor: { dia: number; hora: number; valor: number } | null
  /**
    La hora más tranquila de la semana, entre las que el local vende de
    verdad (con ventas en al menos la mitad de los días): una franja suelta
    con una venta a las 7 no cuenta. `valor`: promedio por día.
  */
  tranquila: { hora: number; valor: number } | null
}

export function mapaDelLocal(
  filas: VentaPorHora[],
  canales: readonly CanalDeHora[],
  medida: MedidaDeHora,
  desde: string,
  hasta: string,
): MapaDelLocal {
  const propias = filas.filter((f) => canales.includes(f.canal))
  const cuenta = diasDelPeriodo(desde, hasta)
  const vacio: MapaDelLocal = { dias: [], horas: [], valores: [], maximo: 0, porDia: [], mejor: null, tranquila: null }
  if (propias.length === 0) return vacio
  const primera = Math.min(...propias.map((f) => f.hora))
  const ultima = Math.max(...propias.map((f) => f.hora))
  const horas = Array.from({ length: ultima - primera + 1 }, (_, i) => primera + i)
  const valores = Array.from({ length: 7 }, () => horas.map(() => 0))
  const sumas = Array.from({ length: 7 }, () => ({ ventas: 0, vendido: 0 }))
  for (const f of propias) {
    // Un día que no está en el período no se promedia (no debería venir).
    const veces = cuenta[f.dia - 1]
    if (!veces) continue
    valores[f.dia - 1][f.hora - primera] += (medida === 'ventas' ? f.ventas : f.vendido) / veces
    sumas[f.dia - 1].ventas += f.ventas
    sumas[f.dia - 1].vendido += f.vendido
  }
  const dias = [...new Set(propias.map((f) => f.dia))].filter((d) => cuenta[d - 1] > 0).sort((a, b) => a - b)
  let mejor: MapaDelLocal['mejor'] = null
  for (const d of dias) {
    valores[d - 1].forEach((v, i) => {
      if (v > 0 && (!mejor || v > mejor.valor)) mejor = { dia: d, hora: horas[i], valor: v }
    })
  }
  let tranquila: MapaDelLocal['tranquila'] = null
  horas.forEach((h, i) => {
    const conVentas = dias.filter((d) => valores[d - 1][i] > 0).length
    if (conVentas * 2 < dias.length) return
    const valor = dias.reduce((s, d) => s + valores[d - 1][i], 0) / dias.length
    if (!tranquila || valor < tranquila.valor) tranquila = { hora: h, valor }
  })
  const porDia = dias.map((d) => {
    const veces = cuenta[d - 1] || 1
    const s = sumas[d - 1]
    return { dia: d, ventas: s.ventas / veces, vendido: s.vendido / veces, ticket: s.ventas > 0 ? s.vendido / s.ventas : null }
  })
  return { dias, horas, valores, maximo: Math.max(0, ...valores.flat()), porDia, mejor, tranquila }
}

const NOMBRES_DE_DIAS = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']

/** El mapa en una planilla: un renglón por día, una columna por hora, y el día entero. */
export function mapaAListado(m: MapaDelLocal, medida: MedidaDeHora, deQue: string, desde: string, hasta: string): Listado {
  const enPlata = medida === 'vendido'
  const columnas: Columna<number>[] = [
    { titulo: 'Día', ancho: 12, valor: (d) => NOMBRES_DE_DIAS[d - 1] },
    ...m.horas.map((h, i) => ({
      titulo: `${h} a ${h + 1}`,
      tipo: enPlata ? ('importe' as const) : ('numero' as const),
      valor: (d: number) => (enPlata ? redondo(m.valores[d - 1][i]) : Math.round(m.valores[d - 1][i] * 10) / 10),
    })),
    {
      titulo: enPlata ? 'Vendido en un día típico' : 'Ventas en un día típico',
      tipo: enPlata ? 'importe' : 'numero',
      valor: (d) => {
        const p = m.porDia.find((x) => x.dia === d)
        return p ? (enPlata ? redondo(p.vendido) : Math.round(p.ventas * 10) / 10) : null
      },
    },
  ]
  return listado(m.dias, columnas, [
    `Cuándo hay movimiento (${deQue}), del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`,
    `${enPlata ? 'Plata vendida' : 'Cantidad de ventas'} en un lunes típico, un martes típico…: el promedio de esos días en el período, según la hora en que se cargó la venta.`,
    '',
  ])
}

/*
  ─── Productos que se compran juntos ───
  Los pares de productos que salen en la misma venta (función
  reporte_productos_juntos, migración 20261221170000). Hay productos
  genéricos («Atención», «Accesorios varios») que salen con todo: para que
  no tapen lo interesante, sólo quedan los pares que se llevan juntos bastante
  más que por casualidad.
*/

export interface ParVendido {
  a_id: string
  a_codigo: string | null
  a_nombre: string
  ventas_a: number
  b_id: string
  b_codigo: string | null
  b_nombre: string
  ventas_b: number
  juntos: number
}

export interface ProductosJuntos {
  /** Ventas del período, de la parte pedida. */
  ventas: number
  pares: ParVendido[]
}

export async function obtenerProductosJuntos(desde: string, hasta: string, parte: Parte): Promise<ProductosJuntos> {
  const { data, error } = await supabase.rpc('reporte_productos_juntos', { p_desde: desde, p_hasta: hasta, p_parte: parte })
  if (error) throw new Error(error.message)
  const d = data as ProductosJuntos
  return {
    ventas: Number(d.ventas),
    pares: d.pares.map((p) => ({ ...p, ventas_a: Number(p.ventas_a), ventas_b: Number(p.ventas_b), juntos: Number(p.juntos) })),
  }
}

/**
  Cuántas veces más que por casualidad tiene que salir un par para
  mostrarse: 2 es «el doble de lo que daría el azar».
*/
export const VECES_MAS_QUE_EL_AZAR = 2

export interface ParJunto {
  clave: string
  /** El que se vende menos de los dos: «cuando llevan esto…». */
  cuando: { id: string; codigo: string | null; nombre: string; ventas: number }
  /** «…también llevan esto». */
  tambien: { id: string; codigo: string | null; nombre: string; ventas: number }
  juntos: number
  /** De cada 100 ventas con `cuando`, cuántas llevan también `tambien`. */
  parte: number
  /** Cuántas veces más que por casualidad. */
  veces: number
}

export function paresQueVanJuntos(d: ProductosJuntos): ParJunto[] {
  if (d.ventas <= 0) return []
  return d.pares
    .map((p) => {
      const a = { id: p.a_id, codigo: p.a_codigo, nombre: p.a_nombre, ventas: p.ventas_a }
      const b = { id: p.b_id, codigo: p.b_codigo, nombre: p.b_nombre, ventas: p.ventas_b }
      const [cuando, tambien] = a.ventas <= b.ventas ? [a, b] : [b, a]
      return {
        clave: `${p.a_id}|${p.b_id}`,
        cuando,
        tambien,
        juntos: p.juntos,
        parte: cuando.ventas > 0 ? (p.juntos / cuando.ventas) * 100 : 0,
        veces: a.ventas > 0 && b.ventas > 0 ? (p.juntos * d.ventas) / (a.ventas * b.ventas) : 0,
      }
    })
    .filter((p) => p.veces >= VECES_MAS_QUE_EL_AZAR)
    .sort((x, y) => y.juntos - x.juntos || y.parte - x.parte || x.cuando.nombre.localeCompare(y.cuando.nombre, 'es'))
}

export function juntosAListado(pares: ParJunto[], desde: string, hasta: string): Listado {
  return listado(
    pares,
    [
      { titulo: 'Código', valor: (p) => p.cuando.codigo },
      { titulo: 'Cuando llevan', ancho: 40, valor: (p) => p.cuando.nombre },
      { titulo: 'Código', valor: (p) => p.tambien.codigo },
      { titulo: 'También llevan', ancho: 40, valor: (p) => p.tambien.nombre },
      { titulo: 'Veces juntos', tipo: 'numero', valor: (p) => p.juntos },
      { titulo: '% que también lo lleva', tipo: 'numero', valor: (p) => Math.round(p.parte) },
      { titulo: 'Veces más que por casualidad', tipo: 'numero', valor: (p) => Math.round(p.veces * 10) / 10 },
    ],
    [
      `Productos que se compran juntos, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`,
      `Pares que salieron en la misma venta 3 veces o más y al menos ${VECES_MAS_QUE_EL_AZAR} veces más que por casualidad.`,
      '',
    ],
  )
}
