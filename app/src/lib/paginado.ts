/*
  Las listas por páginas (regla 17 de la fábrica, pedido del 03/12).

  Toda lista que crece va de a 50, con el total a la vista y los números
  de página abajo. Antes cada lista traía «los primeros 100» (o 200, o
  50) y cortaba sin avisar: Productos mostraba 100 de 2.367.

  Dos formas, según la lista:
  - La base trae sólo la página (`.range(desde, hasta)` con el total), y
    ordena ella sobre todos los registros. Es lo de las listas grandes.
  - La pantalla trae todo (de a mil, `todasLasFilas`), ordena y muestra
    de a 50. Es lo de las listas medianas o las que suman totales,
    agrupan o cruzan dos consultas.

  Acá vive sólo la cuenta, sin React, para poder probarla sola. El hook
  está en `usePagina.ts` y el pie de la lista en `Paginador.tsx`.
*/

export const POR_PAGINA = 50

/** Cuántas páginas hay para un total. Una lista vacía tiene una (vacía). */
export function cantidadDePaginas(total: number, porPagina = POR_PAGINA): number {
  return Math.max(1, Math.ceil(Math.max(0, total) / porPagina))
}

/** Las filas de una página, para `.range()` (las dos puntas incluidas). Página 1 es la primera. */
export function rangoDePagina(pagina: number, porPagina = POR_PAGINA): { desde: number; hasta: number } {
  const desde = (Math.max(1, Math.floor(pagina)) - 1) * porPagina
  return { desde, hasta: desde + porPagina - 1 }
}

/** La página dentro de lo que hay: si la lista se achicó, la última. */
export function paginaValida(pagina: number, total: number, porPagina = POR_PAGINA): number {
  return Math.min(Math.max(1, Math.floor(pagina) || 1), cantidadDePaginas(total, porPagina))
}

/**
  Los botones de página: la primera, la última, la actual y sus vecinas,
  con «…» donde se saltean. Con 7 o menos, todas.
    paginasAMostrar(5, 25) → [1, '…', 4, 5, 6, '…', 25]
*/
export function paginasAMostrar(actual: number, total: number): (number | '…')[] {
  if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1)
  const quedan = new Set([1, total, actual - 1, actual, actual + 1])
  // Cerca de una punta se muestran cinco seguidas, para que la tira no salte de ancho.
  if (actual <= 3) [2, 3, 4, 5].forEach((n) => quedan.add(n))
  if (actual >= total - 2) [total - 4, total - 3, total - 2, total - 1].forEach((n) => quedan.add(n))
  const numeros = [...quedan].filter((n) => n >= 1 && n <= total).sort((a, b) => a - b)
  const tira: (number | '…')[] = []
  numeros.forEach((n, i) => {
    if (i > 0 && n - numeros[i - 1] > 1) tira.push(n - numeros[i - 1] === 2 ? n - 1 : '…')
    tira.push(n)
  })
  return tira
}

/** «51–100 de 1.234». */
export function textoDeRango(pagina: number, total: number, porPagina = POR_PAGINA): string {
  const miles = (n: number) => n.toLocaleString('es-AR')
  if (total <= 0) return 'Sin resultados'
  const { desde } = rangoDePagina(pagina, porPagina)
  const hasta = Math.min(total, desde + porPagina)
  return `${miles(desde + 1)}–${miles(hasta)} de ${miles(total)}`
}

/** La página de una lista que la pantalla ya tiene entera. */
export function filasDePagina<T>(filas: readonly T[], pagina: number, porPagina = POR_PAGINA): T[] {
  const { desde } = rangoDePagina(paginaValida(pagina, filas.length, porPagina), porPagina)
  return filas.slice(desde, desde + porPagina)
}
