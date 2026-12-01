/*
  Todas las filas, de a mil: el servidor nunca entrega más de mil por
  pedido y corta sin avisar. La consulta tiene que venir ordenada por
  algo que no se repita (terminar en `id`), o una fila puede salir dos
  veces o faltar en el salto de una tanda a la otra.
*/
export async function todasLasFilas<T>(
  pedir: (desde: number, hasta: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>,
): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await pedir(desde, desde + 999)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < 1000) return filas
  }
}
