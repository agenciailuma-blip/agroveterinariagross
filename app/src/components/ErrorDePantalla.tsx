import { Component, useState, type ErrorInfo, type ReactNode } from 'react'

/*
  ─────────────────────────────────────────────────────────────
  Cuando una pantalla se rompe (15/12)

  Mostrador 1 se quedaba en blanco al entrar: el Mostrador decía
  «Cargando…» y después desaparecía todo, menú incluido. Un error al
  dibujar una pantalla desarmaba la aplicación entera sin decir nada, y
  Ctrl+R no lo arreglaba porque lo que la rompía estaba guardado en esa
  PC (la venta a medio armar o el cobro sin terminar).

  Ahora el error queda en un cartel: qué pasó, el motivo en letra chica
  (para la foto que le llega a soporte) y dos salidas. Alrededor de cada
  pantalla, el menú sigue andando; alrededor de todo, por si lo que se
  rompe es el menú mismo.
  ─────────────────────────────────────────────────────────────
*/

/*
  Lo que el Mostrador guarda en esta PC para retomar después de un
  refresco. Es lo único que «Empezar de cero» borra: lo que ya se mandó
  a la caja o se cobró está en el sistema central y no se toca.
*/
export const CLAVE_VENTA_EN_CURSO = 'gross.venta-en-curso'
export const CLAVE_COBRANDO = 'gross.mostrador.cobrando'
export const GUARDADO_DEL_MOSTRADOR = [CLAVE_VENTA_EN_CURSO, CLAVE_COBRANDO]

export function borrarLoGuardadoDelMostrador() {
  for (const clave of GUARDADO_DEL_MOSTRADOR) {
    try {
      localStorage.removeItem(clave)
    } catch {
      // Sin acceso al guardado no hay nada que borrar.
    }
  }
}

/** El motivo, corto y en una línea, para la letra chica. */
export function motivoDelError(error: unknown): string {
  const texto =
    error instanceof Error ? `${error.name}: ${error.message}` : typeof error === 'string' ? error : String(error)
  return texto.replace(/\s+/g, ' ').trim().slice(0, 300) || 'Sin detalle'
}

interface Props {
  children: ReactNode
  /** Alrededor de todo: ocupa la pantalla entera, porque no hay menú. */
  completa?: boolean
  /** Cuando cambia (otra pantalla), el cartel se va y se vuelve a intentar. */
  reiniciarCon?: string
}

interface Estado {
  error: unknown
}

export class ErrorDePantalla extends Component<Props, Estado> {
  state: Estado = { error: null }

  static getDerivedStateFromError(error: unknown): Estado {
    return { error: error ?? new Error('Error sin detalle') }
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    // Para quien abra la consola (soporte con AnyDesk): el error y en qué componente.
    console.error('[Pantalla rota]', error, info.componentStack)
  }

  componentDidUpdate(antes: Props) {
    if (this.state.error != null && antes.reiniciarCon !== this.props.reiniciarCon) this.setState({ error: null })
  }

  render() {
    if (this.state.error == null) return this.props.children
    return <CartelDeError error={this.state.error} completa={this.props.completa} />
  }
}

function CartelDeError({ error, completa }: { error: unknown; completa?: boolean }) {
  const [confirmando, setConfirmando] = useState(false)

  function empezarDeCero() {
    borrarLoGuardadoDelMostrador()
    window.location.reload()
  }

  const motivo = motivoDelError(error)

  return (
    <div className={completa ? 'grid min-h-screen place-items-center bg-piedra-50 p-4' : 'grid place-items-center py-10'}>
      <div role="alert" className="w-full max-w-md rounded-xl bg-white p-5 shadow-sm ring-1 ring-borde">
        <h1 className="text-lg font-semibold text-tinta">Algo falló en esta pantalla</h1>
        <p className="mt-1 text-sm text-piedra-600">
          Probá volver a cargarla. Si el cartel vuelve a aparecer, probá «Empezar de cero en esta PC». Si sigue
          igual, sacale una foto a este cartel y mandásela a soporte.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            onClick={() => window.location.reload()}
            className="rounded-lg bg-marca-700 px-4 py-2 text-sm font-medium text-white hover:bg-marca-800"
          >
            Volver a cargar
          </button>
          {!confirmando && (
            <button
              onClick={() => setConfirmando(true)}
              className="rounded-lg border border-borde px-4 py-2 text-sm font-medium text-tinta hover:bg-piedra-50"
            >
              Empezar de cero en esta PC
            </button>
          )}
        </div>

        {confirmando && (
          <div className="mt-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <p>
              Se borra de esta computadora la venta que se estaba armando en el Mostrador y el cobro sin terminar. Lo
              que ya se mandó a la caja o se cobró no se toca. Esto no se puede deshacer: los productos de esa venta hay
              que volver a pasarlos.
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button
                onClick={empezarDeCero}
                className="rounded-lg bg-amber-700 px-4 py-2 text-sm font-medium text-white hover:bg-amber-800"
              >
                Borrar y volver a cargar
              </button>
              <button
                onClick={() => setConfirmando(false)}
                className="rounded-lg px-4 py-2 text-sm font-medium text-amber-900 hover:bg-amber-100"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}

        <p className="mt-4 text-xs break-words text-piedra-600">
          {motivo} · {window.location.pathname}
        </p>
      </div>
    </div>
  )
}
