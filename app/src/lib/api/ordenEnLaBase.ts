import type { Orden } from '@/lib/orden'

/*
  El orden de una lista que ordena la base (regla 16 con la 17: si la
  lista va por páginas, ordena el servidor, para que el orden sea de
  todos los registros y no sólo de la página a la vista).

  `columnas` dice a qué columna de la base va cada columna de la tabla
  en pantalla. Para el texto con números adentro (códigos, nombres) se
  usan las columnas `orden_*` que agrega la migración 20261203150000:
  ordenan como la pantalla, con los números como números («9» antes que
  «10») y sin espacios de más. Lo vacío va siempre al final.

  `porDefecto` es el orden de la lista sin elegir nada, y termina en
  algo que no se repite (el id), para que ninguna fila salga en dos
  páginas ni falte en el salto de una a otra.
*/
// Los tipos de las consultas de supabase son muy hondos para pedirlos
// genéricos acá (TS2589): se toma cualquier consulta y se devuelve la misma.
type Ordenable = { order: (columna: string, opciones?: { ascending?: boolean; nullsFirst?: boolean }) => Ordenable }

export type OrdenDeLaBase = readonly (readonly [columna: string, ascendente: boolean])[]

export function ordenarEnLaBase<Q>(
  consulta: Q,
  orden: Orden,
  /** Una columna de la base, o varias en cadena (tipo, punto de venta, número). */
  columnas: Record<string, string | readonly string[]>,
  porDefecto: OrdenDeLaBase,
): Q {
  let q = consulta as unknown as Ordenable
  const elegida = orden ? columnas[orden.columna] : undefined
  const usadas = new Set<string>(elegida === undefined ? [] : typeof elegida === 'string' ? [elegida] : elegida)
  for (const columna of usadas) q = q.order(columna, { ascending: orden!.sentido === 'asc', nullsFirst: false })
  for (const [columna, ascendente] of porDefecto) {
    if (!usadas.has(columna)) q = q.order(columna, { ascending: ascendente, nullsFirst: false })
  }
  return q as unknown as Q
}

/**
  Pide una página a la base. `armar(desde, hasta)` arma la consulta
  entera (con `count: 'exact'` y su `.range(desde, hasta)`).

  Si la página ya no existe (la lista se achicó desde que se eligió, o
  se volvió a la pantalla con otros datos), la base contesta error
  PGRST103: entonces se pide la última que hay. El `Paginador` muestra
  la página corregida, porque la calcula con el total.
*/
type Respuesta = { data: unknown[] | null; error: { message: string; code?: string } | null; count: number | null }

export async function pedirPagina<F>(
  armar: (desde: number, hasta: number) => PromiseLike<Respuesta>,
  pagina: { desde: number; hasta: number },
): Promise<{ filas: F[]; total: number }> {
  const porPagina = pagina.hasta - pagina.desde + 1
  let r = await armar(pagina.desde, pagina.hasta)
  if (r.error?.code === 'PGRST103') {
    const conteo = await armar(0, 0)
    if (conteo.error) throw new Error(conteo.error.message)
    const total = conteo.count ?? 0
    const desde = Math.max(0, Math.ceil(total / porPagina) - 1) * porPagina
    r = await armar(desde, desde + porPagina - 1)
  }
  if (r.error) throw new Error(r.error.message)
  return { filas: (r.data ?? []) as F[], total: r.count ?? 0 }
}
