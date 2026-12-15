import { supabase } from '@/lib/supabase'

/*
  Las categorías y sus subcategorías.

  La tabla `categoria` es un árbol desde el principio (`padre_id`); desde
  la pantalla se arman dos niveles: «Alimentos» → «Alimento seco». Las
  reglas —el nombre repetido, los dos niveles, quitar sólo una vacía—
  viven en las funciones de la base (`guardar_categoria`,
  `quitar_categoria`), así valen igual vengan de donde vengan. Acá se
  arma el árbol para mostrarlo y se traducen los errores al mostrador.
*/

export interface Categoria {
  id: string
  nombre: string
  padre_id: string | null
  orden: number
  /** Los productos de esta categoría exacta (sin los de sus subcategorías). */
  productos: number
}

export interface CategoriaEnArbol extends Categoria {
  nivel: number
  /** «Alimentos › Alimento seco»; para una principal, su nombre. */
  ruta: string
  /** Los productos con los de sus subcategorías. */
  productosConSubcategorias: number
  subcategorias: number
}

export const SEPARADOR = ' › '

const porOrdenYNombre = (a: { orden: number; nombre: string }, b: { orden: number; nombre: string }) =>
  a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es')

/*
  Pone cada subcategoría debajo de su madre, en el orden de cada nivel.
  Una categoría cuya madre no está (quitada, o la lista vino recortada)
  se muestra como principal: perderla de vista sería peor.
*/
export function armarArbol<T extends { id: string; nombre: string; padre_id: string | null; orden: number }>(
  lista: T[],
): (T & { nivel: number; ruta: string })[] {
  const ids = new Set(lista.map((c) => c.id))
  const hijas = new Map<string | null, T[]>()
  for (const c of lista) {
    const madre = c.padre_id && ids.has(c.padre_id) ? c.padre_id : null
    hijas.set(madre, [...(hijas.get(madre) ?? []), c])
  }

  const salida: (T & { nivel: number; ruta: string })[] = []
  const visitadas = new Set<string>()
  const recorrer = (madre: string | null, nivel: number, ruta: string) => {
    for (const c of [...(hijas.get(madre) ?? [])].sort(porOrdenYNombre)) {
      if (visitadas.has(c.id)) continue // un ciclo en los datos no cuelga la pantalla
      visitadas.add(c.id)
      const propia = ruta ? `${ruta}${SEPARADOR}${c.nombre}` : c.nombre
      salida.push({ ...c, nivel, ruta: propia })
      recorrer(c.id, nivel + 1, propia)
    }
  }
  recorrer(null, 0, '')
  return salida
}

/** La categoría y todo lo que cuelga de ella: lo que trae el filtro «Alimentos». */
export function idsDentroDe(id: string, lista: { id: string; padre_id: string | null }[]): string[] {
  const salida = [id]
  for (let i = 0; i < salida.length; i++) {
    for (const c of lista) if (c.padre_id === salida[i] && !salida.includes(c.id)) salida.push(c.id)
  }
  return salida
}

/** Las que pueden tener subcategorías: las principales. */
export function posiblesMadres<T extends { id: string; padre_id: string | null }>(lista: T[], excepto?: string): T[] {
  return lista.filter((c) => c.padre_id === null && c.id !== excepto)
}

export function conTotales(lista: Categoria[]): CategoriaEnArbol[] {
  return armarArbol(lista).map((c) => {
    const dentro = idsDentroDe(c.id, lista)
    return {
      ...c,
      productosConSubcategorias: lista.filter((x) => dentro.includes(x.id)).reduce((s, x) => s + x.productos, 0),
      subcategorias: dentro.length - 1,
    }
  })
}

/*
  Lo que puede salir mal al guardar, dicho para el mostrador. Los
  mensajes de las funciones de la base ya vienen en castellano y pasan
  tal cual; esto cubre lo que llega de afuera de ellas.
*/
export function explicarErrorDeCategoria(e: { message?: string; code?: string } | null | undefined): string {
  const msj = e?.message ?? ''
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(msj) || (typeof navigator !== 'undefined' && navigator.onLine === false)) {
    return 'Hace falta internet para crear o cambiar una categoría. Probá de nuevo cuando vuelva la conexión.'
  }
  if (e?.code === '42501' || /row-level security|permission denied/i.test(msj)) {
    return 'Tu usuario no puede editar productos: pedíselo a quien administra el sistema.'
  }
  if (e?.code === '23505' || /duplicate key|unique constraint/i.test(msj)) {
    return 'Ya existe una categoría con ese nombre.'
  }
  return msj || 'No se pudo guardar la categoría.'
}

async function llamar<T>(promesa: PromiseLike<{ data: T; error: { message: string; code?: string } | null }>): Promise<T> {
  let r: { data: T; error: { message: string; code?: string } | null }
  try {
    r = await promesa
  } catch (e) {
    throw new Error(explicarErrorDeCategoria(e instanceof Error ? e : { message: String(e) }))
  }
  if (r.error) throw new Error(explicarErrorDeCategoria(r.error))
  return r.data
}

export async function listarCategorias(): Promise<Categoria[]> {
  const [cats, prods] = await Promise.all([
    llamar(
      supabase
        .from('categoria')
        .select('id, nombre, padre_id, orden')
        .is('eliminado_en', null),
    ),
    llamar(supabase.rpc('productos_por_categoria')),
  ])
  const cuenta = new Map(((prods ?? []) as { categoria_id: string; productos: number }[]).map((f) => [f.categoria_id, Number(f.productos)]))
  return ((cats ?? []) as Omit<Categoria, 'productos'>[]).map((c) => ({ ...c, productos: cuenta.get(c.id) ?? 0 }))
}

/** Crea (sin id) o cambia una categoría. Devuelve su id. */
export async function guardarCategoria(datos: {
  id?: string | null
  nombre: string
  padreId: string | null
  orden?: number | null
}): Promise<string> {
  return (await llamar(
    supabase.rpc('guardar_categoria', {
      p_id: datos.id ?? null,
      p_nombre: datos.nombre,
      p_padre_id: datos.padreId,
      p_orden: datos.orden ?? null,
    }),
  )) as string
}

/** Pasa los productos de una categoría a otra; devuelve cuántos pasaron. */
export async function moverProductos(origen: string, destino: string): Promise<number> {
  return Number(await llamar(supabase.rpc('mover_productos_de_categoria', { p_origen: origen, p_destino: destino })))
}

export async function quitarCategoria(id: string): Promise<void> {
  await llamar(supabase.rpc('quitar_categoria', { p_id: id }))
}
