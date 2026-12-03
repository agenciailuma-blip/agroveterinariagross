import { cantidadDePaginas, paginaValida, paginasAMostrar, textoDeRango } from '@/lib/paginado'
import type { EstadoDePagina } from '@/lib/usePagina'

/*
  El pie de una lista por páginas (regla 17): «51–100 de 1.234» y
  ‹ Anterior · 1 … 4 [5] 6 … 25 · Siguiente ›. Con una sola página, sólo
  el total. En celular, ‹ 5 de 25 › sin los números, para entrar en 375 px.

  Va debajo de la tabla (o de las tarjetas), adentro del mismo recuadro o
  justo afuera. Al cambiar de página sube a la cabecera de la lista.
*/
export default function Paginador({
  pagina,
  total,
  className = '',
  cargando = false,
}: {
  pagina: EstadoDePagina
  /** El total de registros de la lista, con los filtros puestos. */
  total: number | null | undefined
  className?: string
  /** Mientras llega la página nueva, los botones esperan. */
  cargando?: boolean
}) {
  if (total == null) return null
  const paginas = cantidadDePaginas(total, pagina.porPagina)
  const actual = paginaValida(pagina.pagina, total, pagina.porPagina)

  if (paginas <= 1) {
    if (total <= 0) return null
    return (
      <p className={`px-3 py-2 text-xs text-piedra-600 ${className}`}>
        {total.toLocaleString('es-AR')} en total
      </p>
    )
  }

  function ir(p: number, boton: HTMLElement) {
    pagina.irA(p)
    // Que la página nueva se vea desde arriba, sin quedar al pie.
    // La lista es lo que está antes del pie; si el pie va dentro de un renglón, la lista entera.
    const nav = boton.closest('nav')
    const renglon = nav?.closest('li')
    const lista =
      boton.closest('[data-lista]') ?? (renglon ? renglon.parentElement : (nav?.previousElementSibling ?? nav?.parentElement))
    lista?.scrollIntoView?.({ block: 'start', behavior: 'smooth' })
    // Si la lista tiene su propio desplazamiento (tabla con alto fijo), también arriba.
    if (lista instanceof HTMLElement && lista.scrollTop > 0) lista.scrollTop = 0
  }

  const forma =
    'h-11 min-w-11 sm:h-9 sm:min-w-9 items-center justify-center rounded-lg px-2 text-sm ring-1 focus-visible:outline-2 focus-visible:outline-marca-500'
  const comun = 'bg-white text-piedra-700 ring-borde hover:bg-piedra-50 disabled:opacity-40 disabled:hover:bg-white'
  const boton = `inline-flex ${forma} ${comun}`

  return (
    <nav
      aria-label="Páginas de la lista"
      className={`flex flex-wrap items-center justify-between gap-2 px-3 py-2 ${className}`}
    >
      <p className="text-xs text-piedra-600" aria-live="polite">
        {textoDeRango(actual, total, pagina.porPagina)}
      </p>
      <div className="flex items-center gap-1">
        <button
          type="button"
          className={boton}
          disabled={actual <= 1 || cargando}
          onClick={(e) => ir(actual - 1, e.currentTarget)}
          aria-label="Página anterior"
        >
          ‹<span className="ml-1 hidden sm:inline">Anterior</span>
        </button>
        {/* En celular, sólo «5 de 25». */}
        <span className="px-2 text-sm text-piedra-700 sm:hidden">
          {actual} de {paginas}
        </span>
        {paginasAMostrar(actual, paginas).map((p, i) =>
          p === '…' ? (
            <span key={`s${i}`} aria-hidden className="hidden px-1 text-piedra-400 sm:inline">
              …
            </span>
          ) : (
            <button
              key={p}
              type="button"
              className={`hidden sm:inline-flex ${forma} ${p === actual ? 'bg-marca-700 font-medium text-white ring-marca-700' : comun}`}
              aria-current={p === actual ? 'page' : undefined}
              aria-label={`Página ${p}`}
              disabled={cargando && p !== actual}
              onClick={(e) => p !== actual && ir(p, e.currentTarget)}
            >
              {p}
            </button>
          ),
        )}
        <button
          type="button"
          className={boton}
          disabled={actual >= paginas || cargando}
          onClick={(e) => ir(actual + 1, e.currentTarget)}
          aria-label="Página siguiente"
        >
          <span className="mr-1 hidden sm:inline">Siguiente</span>›
        </button>
      </div>
    </nav>
  )
}
