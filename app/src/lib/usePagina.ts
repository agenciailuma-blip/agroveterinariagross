import { useCallback, useMemo, useState } from 'react'
import { filasDePagina, paginaValida, rangoDePagina, POR_PAGINA } from '@/lib/paginado'

/*
  La página a la vista de una lista (ver `paginado.ts`).

    const pagina = usePagina('productos', [busqueda, filtros, orden.orden])
    …
    <Paginador pagina={pagina} total={total} />

  - `reinicio`: lo que, si cambia, vuelve a la página 1 (la búsqueda, los
    filtros, el orden). Se compara por contenido, no por referencia.
  - Se acuerda de la página mientras dure la sesión de la PC (sessionStorage):
    abrir un registro en otra pantalla y volver deja la misma página.
*/
export interface EstadoDePagina {
  pagina: number
  irA: (pagina: number) => void
  porPagina: number
  /** Para `.range(desde, hasta)`. */
  desde: number
  hasta: number
}

type Guardado = { firma: string; pagina: number }

function leer(clave: string, firma: string): number {
  try {
    const g = JSON.parse(sessionStorage.getItem(clave) ?? 'null') as Guardado | null
    return g && g.firma === firma && Number.isInteger(g.pagina) && g.pagina > 0 ? g.pagina : 1
  } catch {
    return 1
  }
}

function guardar(clave: string, g: Guardado) {
  try {
    if (g.pagina <= 1) sessionStorage.removeItem(clave)
    else sessionStorage.setItem(clave, JSON.stringify(g))
  } catch {
    // Sin almacenamiento: la página no se recuerda, nada más.
  }
}

export function usePagina(tablaId: string, reinicio: readonly unknown[] = []): EstadoDePagina {
  const clave = `gross.pagina.${tablaId}`
  const firma = JSON.stringify(reinicio)
  const [estado, setEstado] = useState<Guardado>(() => ({ firma, pagina: leer(clave, firma) }))

  // Cambió la búsqueda, un filtro o el orden: página 1, sin esperar un efecto.
  const pagina = estado.firma === firma ? estado.pagina : 1

  const irA = useCallback(
    (p: number) => {
      const g = { firma, pagina: Math.max(1, Math.floor(p) || 1) }
      guardar(clave, g)
      setEstado(g)
    },
    [clave, firma],
  )

  return { pagina, irA, porPagina: POR_PAGINA, ...rangoDePagina(pagina) }
}

/** La página corregida si la lista se achicó (por ejemplo, se dio de baja lo último). */
export function paginaDentroDe(estado: EstadoDePagina, total: number): number {
  return paginaValida(estado.pagina, total, estado.porPagina)
}

/**
  Para las listas que la pantalla ya tiene enteras (ordenadas con
  `useOrden`): la página a la vista y el estado para el `Paginador`.
  Cambiar el orden o lo que se pase en `reinicio` vuelve a la página 1.

    const orden = useOrden('fiados', datos, columnas)
    const vista = usePaginaEnPantalla('fiados', orden.filas, [busqueda, orden.orden])
    … vista.filas.map(…) … <Paginador pagina={vista.pagina} total={vista.total} />
*/
export function usePaginaEnPantalla<T>(tablaId: string, filas: readonly T[], reinicio: readonly unknown[] = []) {
  const pagina = usePagina(tablaId, reinicio)
  const filasDeLaPagina = useMemo(() => filasDePagina(filas, pagina.pagina, pagina.porPagina), [filas, pagina.pagina, pagina.porPagina])
  return { pagina, filas: filasDeLaPagina, total: filas.length }
}
