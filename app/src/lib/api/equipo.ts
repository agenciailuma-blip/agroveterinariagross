import { supabase } from '@/lib/supabase'
import type { Parte } from '@/lib/api/reportes'
import type { Celda, ColumnaDeListado, Listado } from '@/lib/importacion/exportar'

/*
  ─────────────────────────────────────────────────────────────
  Estadísticas del equipo: los vendedores (pedido del 21/12)

  Spec: docs/specs/2026-12-21 Estadísticas del equipo - vendedores.md

  La base arma los números de cada vendedor en un período
  (`reporte_equipo_vendedores`); acá se calculan los promedios, la parte
  de cada uno, el margen y los cuadros de su ficha. La pantalla está en
  `components/ReporteEquipo.tsx`.

  Lo ven sólo quienes tienen «Ver reportes» y «Ver todas las ventas»:
  un vendedor no ve los números de sus compañeros (decidido con el
  usuario el 21/12). La base lo frena igual.
  ─────────────────────────────────────────────────────────────
*/

/*
  Desde cuándo cada uno vende con su PIN. Antes del 05/12 las ventas de
  los mostradores quedaban a nombre de quien había iniciado sesión en la
  PC (casi siempre Lucas Gross), así que comparar vendedores antes de esa
  fecha diría cualquier cosa. Se muestra igual, con un aviso, pero no
  entra ni en la comparación ni en el «quién vendió más».
*/
export const DESDE_EL_PIN = '2026-12-05'

export interface VendedorDelPeriodo {
  /** `null`: las ventas sin vendedor (la tienda online, sobre todo). */
  id: string | null
  nombre: string | null
  rol: string | null
  /** Una cuenta de PC compartida («Mostrador 1 y 2»): no es una persona. */
  compartida: boolean
  ventas: number
  cobrado: number
  devuelto: number
  devoluciones: number
  renglones: number
  dias: number
  clientes: number
  ventas_con_cliente: number
  a_cuenta: number
  anuladas: number
  anulado: number
  borradores: number
  en_borrador: number
  /** Lo vendido de productos con costo cargado: lo único que entra en el margen. */
  con_costo: number
  costo: number
  /** Renglones cobrados por debajo del precio de lista, y cuánto se dejó de cobrar. */
  rebajas: number
  rebajado: number
  /** Renglones cobrados por encima del precio de lista. */
  subas: number
}

export interface SemanaVendida {
  vendedor_id: string | null
  /** El lunes de la semana. */
  semana: string
  vendido: number
}

export interface HoraVendida {
  vendedor_id: string | null
  /** 1 lunes … 7 domingo. */
  dia: number
  hora: number
  ventas: number
}

export interface CategoriaVendida {
  vendedor_id: string | null
  categoria: string | null
  importe: number
}

export interface ProductoDelVendedor {
  vendedor_id: string | null
  descripcion: string
  cantidad: number
  importe: number
}

export interface PrecioCambiado {
  vendedor_id: string | null
  venta_id: string
  venta: string
  dia: string
  descripcion: string
  cantidad: number
  precio_lista: number
  /** El precio que se acordó, a nivel contado (sin el recargo de la forma de pago). */
  precio_cobrado: number
  motivo: string | null
  /** Quién cambió el precio, si no fue el vendedor de la venta (la caja, por ejemplo). */
  cambiado_por: string | null
  /** Lo que se dejó de cobrar: positivo si se rebajó, negativo si se cobró de más. */
  diferencia: number
}

export interface EquipoDelPeriodo {
  vendedores: VendedorDelPeriodo[]
  semanas: SemanaVendida[]
  horas: HoraVendida[]
  categorias: CategoriaVendida[]
  productos: ProductoDelVendedor[]
  precios_cambiados: PrecioCambiado[]
}

const n = (v: unknown) => Number(v ?? 0)

export async function obtenerEquipo(desde: string, hasta: string, parte: Parte): Promise<EquipoDelPeriodo> {
  const { data, error } = await supabase.rpc('reporte_equipo_vendedores', { p_desde: desde, p_hasta: hasta, p_parte: parte })
  if (error) throw new Error(error.message)
  const e = data as EquipoDelPeriodo
  // Los importes llegan como texto desde la base: se pasan a número una vez acá.
  return {
    vendedores: e.vendedores.map((v) => ({
      ...v,
      ventas: n(v.ventas), cobrado: n(v.cobrado), devuelto: n(v.devuelto), devoluciones: n(v.devoluciones),
      renglones: n(v.renglones), dias: n(v.dias), clientes: n(v.clientes), ventas_con_cliente: n(v.ventas_con_cliente),
      a_cuenta: n(v.a_cuenta), anuladas: n(v.anuladas), anulado: n(v.anulado), borradores: n(v.borradores),
      en_borrador: n(v.en_borrador), con_costo: n(v.con_costo), costo: n(v.costo), rebajas: n(v.rebajas),
      rebajado: n(v.rebajado), subas: n(v.subas),
    })),
    semanas: e.semanas.map((s) => ({ ...s, vendido: n(s.vendido) })),
    horas: e.horas.map((h) => ({ ...h, dia: n(h.dia), hora: n(h.hora), ventas: n(h.ventas) })),
    categorias: e.categorias.map((c) => ({ ...c, importe: n(c.importe) })),
    productos: e.productos.map((p) => ({ ...p, cantidad: n(p.cantidad), importe: n(p.importe) })),
    precios_cambiados: e.precios_cambiados.map((p) => ({
      ...p, cantidad: n(p.cantidad), precio_lista: n(p.precio_lista), precio_cobrado: n(p.precio_cobrado),
      diferencia: n(p.diferencia),
    })),
  }
}

/* ═══════════════════════ La tabla ═══════════════════════ */

/** La clave de un vendedor en la pantalla: las ventas sin vendedor también son una fila. */
export const claveDe = (id: string | null) => id ?? 'sin-vendedor'

export const SIN_VENDEDOR = 'Sin vendedor'

export interface FilaDeVendedor {
  clave: string
  id: string | null
  nombre: string
  rol: string | null
  /** Persona que vende. Las cuentas compartidas y las ventas sin vendedor van aparte. */
  persona: boolean
  ventas: number
  /** Lo cobrado menos lo devuelto. */
  vendido: number
  /** Qué parte de lo vendido por todos, de 0 a 100. */
  parte: number | null
  ticket: number | null
  productos_por_venta: number | null
  dias: number
  por_dia: number | null
  margen: number | null
  /** De cada $100 vendidos con costo cargado, cuántos quedan. */
  margen_porcentaje: number | null
  /** Qué parte de lo vendido tiene costo cargado, de 0 a 100. */
  cobertura: number | null
  datos: VendedorDelPeriodo
}

const dividir = (a: number, b: number) => (b > 0 ? a / b : null)

/*
  Una fila por vendedor. Las personas primero, de la que más vendió a la
  que menos; al final, en gris, las cuentas compartidas y las ventas sin
  vendedor (decidido con el usuario: no son una persona y no compiten).
*/
export function filasDeVendedores(vendedores: VendedorDelPeriodo[]): FilaDeVendedor[] {
  const total = vendedores.reduce((s, v) => s + (v.cobrado - v.devuelto), 0)
  return vendedores
    .map((v): FilaDeVendedor => {
      const vendido = v.cobrado - v.devuelto
      const margen = v.con_costo > 0 ? v.con_costo - v.costo : null
      return {
        clave: claveDe(v.id),
        id: v.id,
        nombre: v.nombre ?? SIN_VENDEDOR,
        rol: v.rol,
        persona: v.id !== null && !v.compartida,
        ventas: v.ventas,
        vendido,
        parte: total > 0 ? (vendido / total) * 100 : null,
        ticket: dividir(v.cobrado, v.ventas),
        productos_por_venta: dividir(v.renglones, v.ventas),
        dias: v.dias,
        por_dia: dividir(vendido, v.dias),
        margen,
        margen_porcentaje: margen === null ? null : (margen / v.con_costo) * 100,
        // Sobre lo vendido neto: `con_costo` ya tiene las devoluciones restadas.
        cobertura: vendido > 0 ? Math.min(100, (v.con_costo / vendido) * 100) : null,
        datos: v,
      }
    })
    .sort((a, b) => Number(b.persona) - Number(a.persona) || b.vendido - a.vendido || a.nombre.localeCompare(b.nombre))
}

export interface TotalesDelEquipo {
  vendido: number
  ventas: number
  ticket: number | null
  /** La persona que más vendió. `null` si no vendió nadie. */
  primero: FilaDeVendedor | null
}

export function totalesDelEquipo(filas: FilaDeVendedor[]): TotalesDelEquipo {
  const vendido = filas.reduce((s, f) => s + f.vendido, 0)
  const ventas = filas.reduce((s, f) => s + f.ventas, 0)
  const cobrado = filas.reduce((s, f) => s + f.datos.cobrado, 0)
  const personas = filas.filter((f) => f.persona && f.vendido > 0)
  const primero = personas.reduce<FilaDeVendedor | null>((m, f) => (m === null || f.vendido > m.vendido ? f : m), null)
  return { vendido, ventas, ticket: dividir(cobrado, ventas), primero }
}

/** Lo vendido por cada uno en el período anterior, para la flechita de la tabla. */
export function vendidoPorClave(vendedores: VendedorDelPeriodo[]): Map<string, number> {
  return new Map(vendedores.map((v) => [claveDe(v.id), v.cobrado - v.devuelto]))
}

/*
  Si el período toca días de antes del PIN, los números de cada uno no
  son de cada uno: se avisa, y no se compara ni se dice quién vendió más.
*/
export const tocaAntesDelPin = (desde: string) => desde < DESDE_EL_PIN

/* ═══════════════════════ La ficha ═══════════════════════ */

export interface Semana {
  semana: string
  vendido: number
  /** Lo que vendió en promedio cada persona del equipo esa semana. */
  promedio: number
}

/*
  Lo vendido semana a semana, con el promedio de las personas del equipo
  que vendieron esa semana: así una semana floja de todos no se lee como
  una semana floja de uno.
*/
export function semanasDe(clave: string, semanas: SemanaVendida[], personas: Set<string>): Semana[] {
  const todas = [...new Set(semanas.map((s) => s.semana))].sort()
  return todas.map((semana) => {
    const deLaSemana = semanas.filter((s) => s.semana === semana)
    const propias = deLaSemana.filter((s) => claveDe(s.vendedor_id) === clave)
    const delEquipo = deLaSemana.filter((s) => personas.has(claveDe(s.vendedor_id)))
    return {
      semana,
      vendido: propias.reduce((t, s) => t + s.vendido, 0),
      promedio: delEquipo.length > 0 ? delEquipo.reduce((t, s) => t + s.vendido, 0) / delEquipo.length : 0,
    }
  })
}

export const DIAS_DE_LA_SEMANA = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'] as const

export interface MapaDeHoras {
  /** De la primera a la última hora en que vendió alguien del equipo. */
  horas: number[]
  /** `ventas[dia - 1][i]`: ventas del día a la hora `horas[i]`. */
  ventas: number[][]
  maximo: number
  /** Los días que tienen alguna venta (no se muestra un domingo vacío). */
  dias: number[]
}

/*
  El cuadro de días × horas. Las horas van de la primera a la última en
  que vendió cualquiera del equipo, para que dos fichas se puedan comparar
  a simple vista; los días sin ninguna venta del equipo no se muestran.
*/
export function mapaDeHoras(clave: string, horas: HoraVendida[]): MapaDeHoras {
  if (horas.length === 0) return { horas: [], ventas: [], maximo: 0, dias: [] }
  const desde = Math.min(...horas.map((h) => h.hora))
  const hasta = Math.max(...horas.map((h) => h.hora))
  const lista = Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i)
  const ventas = Array.from({ length: 7 }, () => lista.map(() => 0))
  for (const h of horas) {
    if (claveDe(h.vendedor_id) !== clave) continue
    ventas[h.dia - 1][h.hora - desde] += h.ventas
  }
  const dias = [...new Set(horas.map((h) => h.dia))].sort((a, b) => a - b)
  return { horas: lista, ventas, maximo: Math.max(0, ...ventas.flat()), dias }
}

export const SIN_CATEGORIA = 'Sin categoría'

export interface ParteDeCategoria {
  categoria: string
  importe: number
  /** De 0 a 100, sobre lo que vendió este vendedor. */
  parte: number
}

export function categoriasDe(clave: string, categorias: CategoriaVendida[]): ParteDeCategoria[] {
  const propias = categorias.filter((c) => claveDe(c.vendedor_id) === clave && c.importe > 0)
  const total = propias.reduce((s, c) => s + c.importe, 0)
  return propias
    .map((c) => ({ categoria: c.categoria ?? SIN_CATEGORIA, importe: c.importe, parte: total > 0 ? (c.importe / total) * 100 : 0 }))
    .sort((a, b) => b.importe - a.importe)
}

export function productosDe(clave: string, productos: ProductoDelVendedor[]): ProductoDelVendedor[] {
  return productos.filter((p) => claveDe(p.vendedor_id) === clave).sort((a, b) => b.importe - a.importe)
}

export function preciosDe(clave: string, precios: PrecioCambiado[]): PrecioCambiado[] {
  return precios.filter((p) => claveDe(p.vendedor_id) === clave)
}

/* ═══════════════════════ Los Excel ═══════════════════════ */

type Columna<T> = ColumnaDeListado & { valor: (f: T) => Celda }

function listado<T>(filas: T[], columnas: Columna<T>[], antes: string[]): Listado {
  return {
    antes,
    columnas: columnas.map(({ titulo, tipo, ancho }) => ({ titulo, tipo, ancho })),
    filas: filas.map((f) => columnas.map((c) => c.valor(f))),
  }
}

const redondo = (x: number | null) => (x === null ? null : Math.round(x * 100) / 100)

export function vendedoresAListado(filas: FilaDeVendedor[], desde: string, hasta: string): Listado {
  return listado(
    filas,
    [
      { titulo: 'Vendedor', ancho: 28, valor: (f) => f.nombre },
      { titulo: 'Rol', ancho: 16, valor: (f) => (f.persona ? f.rol : 'Cuenta compartida o sin vendedor') },
      { titulo: 'Ventas', tipo: 'numero', valor: (f) => f.ventas },
      { titulo: 'Vendido', tipo: 'importe', valor: (f) => redondo(f.vendido) },
      { titulo: 'Parte del total (%)', tipo: 'numero', valor: (f) => redondo(f.parte) },
      { titulo: 'Ticket promedio', tipo: 'importe', valor: (f) => redondo(f.ticket) },
      { titulo: 'Productos por venta', tipo: 'numero', valor: (f) => redondo(f.productos_por_venta) },
      { titulo: 'Días con ventas', tipo: 'numero', valor: (f) => f.dias },
      { titulo: 'Por día trabajado', tipo: 'importe', valor: (f) => redondo(f.por_dia) },
      { titulo: 'Margen', tipo: 'importe', valor: (f) => redondo(f.margen) },
      { titulo: 'Margen (%)', tipo: 'numero', valor: (f) => redondo(f.margen_porcentaje) },
      { titulo: 'Clientes con nombre', tipo: 'numero', valor: (f) => f.datos.clientes },
      { titulo: 'A cuenta corriente', tipo: 'importe', valor: (f) => redondo(f.datos.a_cuenta) },
      { titulo: 'Precios rebajados', tipo: 'numero', valor: (f) => f.datos.rebajas },
      { titulo: 'Dejado de cobrar', tipo: 'importe', valor: (f) => redondo(f.datos.rebajado) },
      { titulo: 'Anuladas', tipo: 'numero', valor: (f) => f.datos.anuladas },
      { titulo: 'Devoluciones', tipo: 'numero', valor: (f) => f.datos.devoluciones },
      { titulo: 'Sin terminar', tipo: 'numero', valor: (f) => f.datos.borradores },
    ],
    [`Vendedores, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}. Ventas cobradas, con las devoluciones restadas.`, ''],
  )
}

export function preciosAListado(nombre: string, filas: PrecioCambiado[], desde: string, hasta: string): Listado {
  return listado(
    filas,
    [
      { titulo: 'Fecha', tipo: 'fecha', valor: (p) => p.dia },
      { titulo: 'Venta', ancho: 16, valor: (p) => p.venta },
      { titulo: 'Producto', ancho: 40, valor: (p) => p.descripcion },
      { titulo: 'Cantidad', tipo: 'numero', valor: (p) => p.cantidad },
      { titulo: 'Precio de lista', tipo: 'importe', valor: (p) => redondo(p.precio_lista) },
      { titulo: 'Precio acordado', tipo: 'importe', valor: (p) => redondo(p.precio_cobrado) },
      { titulo: 'Dejado de cobrar', tipo: 'importe', valor: (p) => redondo(p.diferencia) },
      { titulo: 'Motivo', ancho: 30, valor: (p) => p.motivo },
      { titulo: 'Lo cambió', ancho: 20, valor: (p) => p.cambiado_por },
    ],
    [`Precios cambiados por ${nombre}, del ${fechaCorta(desde)} al ${fechaCorta(hasta)}. Precios de contado, sin el recargo de la forma de pago. En negativo, lo que se cobró de más.`, ''],
  )
}

function fechaCorta(f: string): string {
  const [a, m, d] = f.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}
