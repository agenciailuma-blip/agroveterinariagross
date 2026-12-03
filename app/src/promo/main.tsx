import { StrictMode, useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { createClient } from '@supabase/supabase-js'
import JuegoTrivia, { type Conexion } from './JuegoTrivia'
import { TRIVIA_DE_EJEMPLO, conexionDePrueba } from './ejemplo'
import type { Resultado, TriviaPublica } from './trivia'
import './promo.css'

/*
  ─────────────────────────────────────────────────────────────
  La página pública de Promos: /promo/<dirección>

  Una entrada aparte de la aplicación (promo.html): no carga el sistema,
  no pide sesión y no guarda nada en el navegador. Habla con la base
  sólo por las tres funciones públicas de la trivia.

  En desarrollo, /promo.html?t=demo muestra una trivia de ejemplo que
  no toca la base.
  ─────────────────────────────────────────────────────────────
*/

function direccion(): string {
  const porRuta = /^\/promo\/([^/?#]+)/.exec(window.location.pathname)?.[1]
  const porParametro = new URLSearchParams(window.location.search).get('t')
  try {
    return decodeURIComponent(porRuta ?? porParametro ?? '').toLowerCase()
  } catch {
    return '' // un enlace mal escrito: «no encontramos esta trivia»
  }
}

const base = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
})

function conexionReal(slug: string): Conexion {
  return {
    async consultar(whatsapp, nombre) {
      const { data, error } = await base.rpc('promo_trivia_consultar', { p_slug: slug, p_whatsapp: whatsapp, p_nombre: nombre })
      if (error) throw error
      return (data as Resultado | null) ?? null
    },
    async participar(datos, respuestas) {
      const { data, error } = await base.rpc('promo_trivia_participar', {
        p_slug: slug,
        p: { ...datos, respuestas },
      })
      if (error) throw error
      return data as Resultado
    },
  }
}

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'lista'; trivia: TriviaPublica; conexion: Conexion }
  | { tipo: 'cerrada'; titulo: string }
  | { tipo: 'no-existe' }
  | { tipo: 'error' }

function Aviso({ titulo, texto, reintentar }: { titulo: string; texto: string; reintentar?: () => void }) {
  return (
    <div className="pr-raiz" style={{ justifyContent: 'center' }}>
      <div className="pr-tarjeta">
        <h1 className="pr-titulo">{titulo}</h1>
        <p className="pr-texto">{texto}</p>
        {reintentar && (
          <button type="button" className="pr-boton" onClick={reintentar}>
            Probar de nuevo
          </button>
        )}
      </div>
    </div>
  )
}

function Pagina() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' })
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    const slug = direccion()
    if (import.meta.env.DEV && slug.startsWith('demo')) {
      const trivia = { ...TRIVIA_DE_EJEMPLO, final: slug === 'demo-raspadita' ? ('raspadita' as const) : ('cartas' as const) }
      setEstado({ tipo: 'lista', trivia, conexion: conexionDePrueba() })
      return
    }
    if (!slug) {
      setEstado({ tipo: 'no-existe' })
      return
    }
    let vivo = true
    base
      .rpc('promo_trivia_publica', { p_slug: slug })
      .then(({ data, error }) => {
        if (!vivo) return
        if (error) return setEstado({ tipo: 'error' })
        const t = data as TriviaPublica | null
        if (!t) return setEstado({ tipo: 'no-existe' })
        if (t.estado === 'cerrada') return setEstado({ tipo: 'cerrada', titulo: t.titulo })
        document.title = `${t.titulo || 'Trivia'} · Agroveterinaria Gross`
        setEstado({ tipo: 'lista', trivia: t, conexion: conexionReal(slug) })
      })
    return () => {
      vivo = false
    }
  }, [intento])

  switch (estado.tipo) {
    case 'cargando':
      return <div className="pr-raiz" style={{ justifyContent: 'center' }}><p className="pr-pista">Cargando…</p></div>
    case 'lista':
      return <JuegoTrivia trivia={estado.trivia} conexion={estado.conexion} />
    case 'cerrada':
      return <Aviso titulo="¡Gracias por venir!" texto="Esta trivia ya terminó. Seguinos para enterarte de la próxima." />
    case 'no-existe':
      return <Aviso titulo="Uy…" texto="No encontramos esta trivia. Revisá el enlace o escaneá de nuevo el código." />
    default:
      return (
        <Aviso
          titulo="Sin conexión"
          texto="No pudimos cargar la trivia. Revisá internet y probá de nuevo."
          reintentar={() => {
            setEstado({ tipo: 'cargando' })
            setIntento((n) => n + 1)
          }}
        />
      )
  }
}

createRoot(document.getElementById('raiz')!).render(
  <StrictMode>
    <Pagina />
  </StrictMode>,
)
