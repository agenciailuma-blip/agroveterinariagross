import { useRef, useState } from 'react'
import type { KeyboardEvent } from 'react'
import { crearReferencia } from '@/lib/api/catalogo'
import type { Referencia, TablaReferencia } from '@/lib/api/catalogo'

const claseInput =
  'w-full rounded-lg border border-borde px-2.5 py-1.5 text-sm text-tinta outline-none focus:border-marca-500 focus:ring-2 focus:ring-marca-500/20'

interface PropsBase {
  tabla: TablaReferencia
  opciones: Referencia[]
  /** Se llama al crear una opción nueva, para refrescar el catálogo de referencias. */
  onCreada: (nueva: Referencia) => void
}

const sinMarcas = (t: string) =>
  t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim()
const mismoNombre = (a: string, b: string) => sinMarcas(a) === sinMarcas(b)

function useAlta({ tabla, onCreada }: Pick<PropsBase, 'tabla' | 'onCreada'>) {
  const [abierto, setAbierto] = useState(false)
  const [texto, setTexto] = useState('')
  const [madre, setMadre] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)
  const input = useRef<HTMLInputElement>(null)

  async function confirmar(alCrear: (r: Referencia) => void) {
    if (!texto.trim()) return
    setGuardando(true)
    setError(null)
    try {
      const nueva = await crearReferencia(tabla, texto, madre || null)
      onCreada(nueva)
      alCrear(nueva)
      setTexto('')
      setMadre('')
      setAbierto(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo crear.')
    } finally {
      setGuardando(false)
    }
  }

  function abrir() {
    setAbierto(true)
    setError(null)
    setTimeout(() => input.current?.focus(), 0)
  }

  return { abierto, setAbierto, texto, setTexto, madre, setMadre, error, guardando, input, confirmar, abrir }
}

/** Desplegable con opción de crear el valor ahí mismo. */
export function SelectConAlta({
  etiqueta,
  valor,
  onCambio,
  tabla,
  opciones,
  onCreada,
  madres,
}: PropsBase & {
  etiqueta: string
  valor: string | null
  onCambio: (id: string | null) => void
  /** Si se pasan, la nueva puede ir dentro de una de ellas (subcategoría). */
  madres?: Referencia[]
}) {
  const alta = useAlta({ tabla, onCreada })

  // Si ya existe, se ofrece elegirla en vez de dejar el error solo.
  const buscada = alta.madre
    ? `${madres?.find((m) => m.id === alta.madre)?.nombre ?? ''} › ${alta.texto}`
    : alta.texto
  const existente = alta.error?.startsWith('Ya existe')
    ? opciones.find((o) => mismoNombre(o.nombre, buscada))
    : undefined

  function alTeclear(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      alta.confirmar((r) => onCambio(r.id))
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      alta.setAbierto(false)
    }
  }

  return (
    <div className="col-span-2">
      <div className="mb-1 flex items-baseline justify-between">
        <span className="text-xs font-medium text-piedra-600">{etiqueta}</span>
        {!alta.abierto && (
          <button
            type="button"
            onClick={alta.abrir}
            className="text-xs font-medium text-marca-700 hover:text-marca-600 hover:underline"
          >
            + Nueva
          </button>
        )}
      </div>

      {alta.abierto ? (
        <div className="space-y-1.5">
          {madres && madres.length > 0 && (
            <select
              value={alta.madre}
              onChange={(e) => alta.setMadre(e.target.value)}
              className={claseInput}
              aria-label="Va dentro de"
            >
              <option value="">Categoría principal</option>
              {madres.map((m) => (
                <option key={m.id} value={m.id}>
                  Dentro de {m.nombre}
                </option>
              ))}
            </select>
          )}
          <div className="flex gap-1.5">
            <input
              ref={alta.input}
              value={alta.texto}
              onChange={(e) => alta.setTexto(e.target.value)}
              onKeyDown={alTeclear}
              placeholder="Nombre"
              className={claseInput}
            />
            {/* En el teléfono no hay Enter a mano: el botón crea lo mismo. */}
            <button
              type="button"
              onClick={() => alta.confirmar((r) => onCambio(r.id))}
              disabled={!alta.texto.trim() || alta.guardando}
              className="shrink-0 rounded-lg bg-marca-700 px-3 text-xs font-medium text-white hover:bg-marca-600 disabled:opacity-50"
            >
              {alta.guardando ? 'Creando…' : 'Crear'}
            </button>
            <button
              type="button"
              onClick={() => alta.setAbierto(false)}
              className="shrink-0 rounded-lg px-2 text-piedra-400 hover:bg-piedra-100 hover:text-piedra-600"
              aria-label="Cancelar"
            >
              <svg className="size-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
              </svg>
            </button>
          </div>
        </div>
      ) : (
        <select
          value={valor ?? ''}
          onChange={(e) => onCambio(e.target.value || null)}
          className={claseInput}
        >
          <option value="">—</option>
          {opciones.map((o) => (
            <option key={o.id} value={o.id}>
              {o.nombre}
            </option>
          ))}
        </select>
      )}

      {alta.error && (
        <p className="mt-1 text-xs text-red-600">
          {alta.error}
          {existente && (
            <>
              {' '}
              <button
                type="button"
                onClick={() => {
                  onCambio(existente.id)
                  alta.setAbierto(false)
                }}
                className="font-medium text-marca-700 underline hover:text-marca-600"
              >
                Usar esa
              </button>
            </>
          )}
        </p>
      )}
    </div>
  )
}

/** Selección múltiple con chips, también con alta al vuelo. */
export function ChipsConAlta({
  etiqueta,
  seleccion,
  onCambio,
  tabla,
  opciones,
  onCreada,
}: PropsBase & {
  etiqueta: string
  seleccion: string[]
  onCambio: (ids: string[]) => void
}) {
  const alta = useAlta({ tabla, onCreada })

  function alternar(id: string) {
    onCambio(seleccion.includes(id) ? seleccion.filter((x) => x !== id) : [...seleccion, id])
  }

  function alTeclear(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Enter') {
      e.preventDefault()
      alta.confirmar((r) => onCambio([...seleccion, r.id]))
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      alta.setAbierto(false)
    }
  }

  return (
    <div className="col-span-2">
      <span className="mb-1.5 block text-xs font-medium text-piedra-600">{etiqueta}</span>
      <div className="flex flex-wrap items-center gap-1.5">
        {opciones.map((o) => {
          const activo = seleccion.includes(o.id)
          return (
            <button
              key={o.id}
              type="button"
              onClick={() => alternar(o.id)}
              className={`rounded-full px-3 py-1 text-xs font-medium ring-1 transition-colors ${
                activo
                  ? 'bg-marca-700 text-white ring-marca-700'
                  : 'bg-white text-piedra-600 ring-borde hover:bg-piedra-50'
              }`}
            >
              {o.nombre}
            </button>
          )
        })}

        {alta.abierto ? (
          <input
            ref={alta.input}
            value={alta.texto}
            onChange={(e) => alta.setTexto(e.target.value)}
            onKeyDown={alTeclear}
            onBlur={() => !alta.texto && alta.setAbierto(false)}
            placeholder="Nombre y Enter"
            className="w-36 rounded-full border border-borde px-3 py-1 text-xs outline-none focus:border-marca-500"
          />
        ) : (
          <button
            type="button"
            onClick={alta.abrir}
            className="rounded-full border border-dashed border-piedra-300 px-3 py-1 text-xs font-medium text-marca-700 hover:border-marca-400 hover:bg-marca-50"
          >
            + Nueva
          </button>
        )}
      </div>
      {alta.error && <p className="mt-1 text-xs text-red-600">{alta.error}</p>}
    </div>
  )
}
