import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import type { EstadoStock } from '@/lib/tipos'

/*
  ─────────────────────────────────────────────────────────────
  Stock, mirado por sí mismo

  Sugerencia 2 de Lucas: que el stock sea una entrada propia del
  menú. Hasta ahora vivía adentro de Productos (una columna más del
  catálogo) y de Inventario (el conteo por sectores), y ninguna de
  las dos contesta la pregunta que se hace todos los días: **qué
  hay que pedir**.

  Esa pregunta tiene una forma distinta de la de Productos. Ahí se
  busca *un* producto para corregirle algo; acá se mira *el
  conjunto* ordenado por urgencia, y casi nunca se toca nada — se
  anota qué comprar. Por eso arranca filtrado en lo que está por
  debajo del umbral en vez de mostrar los 2.261.

  No hay consulta nueva: es `vista_stock`, la misma que pinta los
  estados en el catálogo. Dos fuentes para el mismo semáforo
  terminarían dando dos respuestas distintas.
  ─────────────────────────────────────────────────────────────
*/

export interface FilaStock {
  producto_id: string
  codigo: string
  nombre_interno: string
  unidad_medida: string
  cantidad: number
  umbral_bajo: number
  umbral_critico: number
  estado: EstadoStock
  precio_venta: number
  costo: number | null
  /** De qué envase sale, si es una suelta: entonces `cantidad` son las sueltas. */
  envase_id: string | null
  /** Las sueltas más lo que se puede abrir. Es con lo que se calcula el estado. */
  disponible: number
}

/** El orden en que hay que mirarlos: primero lo que ya se vendió de más. */
const URGENCIA: Record<EstadoStock, number> = {
  sobrevendido: 0,
  critico: 1,
  bajo: 2,
  ok: 3,
}

export type FiltroStock = 'atencion' | 'sobrevendido' | 'critico' | 'bajo' | 'todos'

/*
  Con un depósito elegido, lo mismo pero de ese depósito: la cantidad y
  el estado son los de ahí, contra los mismos umbrales. Sin depósito, el
  total, como siempre. Las dos vistas tienen las mismas columnas a
  propósito, así la pantalla no distingue de dónde vino cada fila.
*/
const origen = (depositoId: string | null) =>
  depositoId
    ? supabase.from('vista_stock_por_deposito')
    : supabase.from('vista_stock')

export async function listarStock(
  filtro: FiltroStock,
  texto: string,
  depositoId: string | null = null,
): Promise<FilaStock[]> {
  // Todos los que cumplen (de a mil; antes cortaba en 500): la pantalla
  // los ordena por urgencia o por la columna elegida y muestra de a 50.
  const armar = (desde: number, hasta: number) => {
  let q = origen(depositoId)
    .select(
      'producto_id, codigo, nombre_interno, unidad_medida, cantidad, umbral_bajo, umbral_critico, estado, precio_venta, costo, envase_id, disponible',
    )
    .eq('activo', true)
    .order('producto_id')
    .range(desde, hasta)

  if (depositoId) q = q.eq('deposito_id', depositoId)

  /*
    'atencion' es el filtro de arranque y agrupa los tres estados que
    piden una decisión. Se pide al servidor y no se filtra en el
    navegador: sobre 2.261 productos, traerlos todos para descartar el
    90% es tiempo de mostrador regalado.
  */
  if (filtro === 'atencion') q = q.in('estado', ['sobrevendido', 'critico', 'bajo'])
  else if (filtro !== 'todos') q = q.eq('estado', filtro)

  if (texto.trim()) {
    const patron = `%${texto.replace(/[%_]/g, '')}%`
    q = q.or(`codigo.ilike.${patron},nombre_interno.ilike.${patron}`)
  }
  return q
  }

  const filas = await todasLasFilas<FilaStock>(armar)
  /*
    El orden se arma acá y no en SQL porque es por urgencia —un orden
    del negocio, no alfabético ni numérico— y expresarlo como un CASE
    dentro de la consulta lo escondería en un string.
  */
  return filas.sort(
    (a, b) => URGENCIA[a.estado] - URGENCIA[b.estado] || a.nombre_interno.localeCompare(b.nombre_interno),
  )
}

/** Cuántos hay en cada estado. Es el encabezado de la pantalla. */
export async function resumenStock(depositoId: string | null = null): Promise<Record<EstadoStock, number>> {
  const cuenta = async (estado: EstadoStock) => {
    let q = origen(depositoId)
      .select('producto_id', { count: 'exact', head: true })
      .eq('activo', true)
      .eq('estado', estado)
    if (depositoId) q = q.eq('deposito_id', depositoId)
    const { count } = await q
    return count ?? 0
  }
  const [sobrevendido, critico, bajo, ok] = await Promise.all([
    cuenta('sobrevendido'),
    cuenta('critico'),
    cuenta('bajo'),
    cuenta('ok'),
  ])
  return { sobrevendido, critico, bajo, ok }
}

/*
  Lo que hay que comprar, en texto, para pegarlo en un WhatsApp al
  proveedor.

  Es deliberadamente tonto: no calcula cuánto pedir —eso necesita la
  venta media mensual, que es la sugerencia 8 y quedó para V3— sino que
  copia la lista de lo que está por debajo del umbral. Hoy esa lista se
  escribe a mano en un papel.
*/
export function comoTexto(filas: FilaStock[]): string {
  return filas
    .map((f) => `${f.codigo}  ${f.nombre_interno}  —  quedan ${f.cantidad} ${f.unidad_medida}`)
    .join('\n')
}
