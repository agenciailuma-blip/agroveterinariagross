import { useEffect, useMemo, useRef, useState } from 'react'
import { Reves, CANTIDAD_DE_REVESES } from './Reveses'
import { pausasDelGiro, proporcionRaspada } from './trivia'

/*
  El final de la trivia: las cartas (estilo «ruedita de promos») o la
  raspadita. Las dos terminan igual: se ve la cara de la carta —la
  imagen que suben en el sistema— con el premio escrito.

  No hay cartas negativas ni una dorada imposible: salga la que salga,
  el premio es el mismo. El giro es puro espectáculo.
*/

const COLORES = ['#8d0b7b', '#64b32e', '#f29fe1', '#ffd23f', '#ffffff', '#d63bb2', '#b0da85']

/** Papelitos que caen. `chicos`: dentro de la tarjeta, para un acierto. */
export function Papelitos({ cantidad = 60, chicos = false }: { cantidad?: number; chicos?: boolean }) {
  const piezas = useMemo(
    () =>
      Array.from({ length: cantidad }, (_, i) => ({
        left: Math.random() * 100,
        color: COLORES[i % COLORES.length],
        demora: Math.random() * (chicos ? 0.25 : 0.8),
        duracion: (chicos ? 0.9 : 2.2) + Math.random() * (chicos ? 0.6 : 1.6),
        dx: `${Math.round((Math.random() - 0.5) * 160)}px`,
        giro: `${Math.round(300 + Math.random() * 600) * (Math.random() < 0.5 ? -1 : 1)}deg`,
        ancho: 6 + Math.random() * 6,
      })),
    [cantidad, chicos],
  )
  return (
    <div className={`pr-papelitos ${chicos ? 'pr-chicos' : ''}`} aria-hidden>
      {piezas.map((p, i) => (
        <span
          key={i}
          className="pr-papelito"
          style={
            {
              left: `${p.left}%`,
              background: p.color,
              width: p.ancho,
              animationDelay: `${p.demora}s`,
              animationDuration: `${p.duracion}s`,
              '--pr-dx': p.dx,
              '--pr-giro': p.giro,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  )
}

function Regalo() {
  return (
    <svg viewBox="0 0 64 64" aria-hidden>
      <rect x="8" y="26" width="48" height="32" rx="4" fill="#8d0b7b" />
      <rect x="4" y="18" width="56" height="12" rx="3" fill="#b81f95" />
      <rect x="28" y="18" width="8" height="40" fill="#ffd23f" />
      <path d="M32 18c-6-12-20-10-16-2 2 4 10 3 16 2zM32 18c6-12 20-10 16-2-2 4-10 3-16 2z" fill="none" stroke="#ffd23f" strokeWidth="4" strokeLinejoin="round" />
    </svg>
  )
}

/**
  La cara de la carta: la imagen que subieron, o un regalo si no hay. Sin
  premio escrito no lleva la franja (el premio puede venir en la imagen).
*/
export function CaraDeCarta({ imagen, premio }: { imagen: string | null; premio: string }) {
  const franja = premio.trim() ? <div className="pr-cara-premio">{premio}</div> : null
  return imagen ? (
    <div className="pr-cara">
      <img src={imagen} alt="" draggable={false} />
      {franja}
    </div>
  ) : (
    <div className="pr-cara pr-cara-sin-imagen">
      <Regalo />
      {franja}
    </div>
  )
}

function Flechas() {
  return (
    <svg className="pr-flechas" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M20 12a8 8 0 01-14 5.3M4 12a8 8 0 0114-5.3" />
      <path d="M18 3v4h-4M6 21v-4h4" />
    </svg>
  )
}

type FaseCartas = 'quieta' | 'girando' | 'esperando' | 'dada-vuelta'

/*
  El mazo: una carta al frente y las vecinas asomando a los costados. Al
  tocar «Girar» las cartas pasan, frenan, y la del frente se da vuelta.
  `listo` dice si ya llegó el código: si el giro termina antes, espera.
*/
export function Cartas({
  imagen,
  premio,
  listo,
  alRevelar,
}: {
  imagen: string | null
  premio: string
  listo: boolean
  alRevelar: () => void
}) {
  const [centro, setCentro] = useState(() => Math.floor(Math.random() * CANTIDAD_DE_REVESES))
  const [fase, setFase] = useState<FaseCartas>('quieta')
  const [avance, setAvance] = useState(0)
  const temporizadores = useRef<number[]>([])
  const revelado = useRef(false)

  useEffect(() => () => temporizadores.current.forEach((t) => window.clearTimeout(t)), [])

  // Terminó el giro y llegó el código: se da vuelta.
  useEffect(() => {
    if (fase !== 'esperando' || !listo) return
    const t = window.setTimeout(() => setFase('dada-vuelta'), 250)
    temporizadores.current.push(t)
  }, [fase, listo])

  useEffect(() => {
    if (fase !== 'dada-vuelta' || revelado.current) return
    revelado.current = true
    const t = window.setTimeout(alRevelar, 900)
    temporizadores.current.push(t)
  }, [fase, alRevelar])

  function girar() {
    if (fase !== 'quieta') return
    setFase('girando')
    const pausas = pausasDelGiro()
    let acumulado = 0
    pausas.forEach((p, i) => {
      acumulado += p
      temporizadores.current.push(
        window.setTimeout(() => {
          setCentro((c) => c + 1)
          setAvance((i + 1) / pausas.length)
          if (i === pausas.length - 1) setFase('esperando')
        }, acumulado),
      )
    })
  }

  const rapido = fase === 'girando'
  const posiciones = [-2, -1, 0, 1, 2]
  const vuelta = fase === 'dada-vuelta'

  return (
    <>
      <div className={`pr-mesa ${rapido ? 'pr-rapido' : ''}`}>
        {posiciones.map((pos) => {
          const k = centro + pos
          const lejos = Math.abs(pos) === 2
          const transform =
            pos === 0
              ? 'translateX(0) rotate(0deg) scale(1)'
              : `translateX(${pos * 58}%) translateY(${Math.abs(pos) * 14}px) rotate(${pos * 9}deg) scale(0.84)`
          return (
            <div
              key={k}
              className={`pr-carta ${pos === 0 ? 'pr-ganadora' : ''} ${pos === 0 && vuelta ? 'pr-dada-vuelta' : ''}`}
              style={{
                transform,
                opacity: lejos || (vuelta && pos !== 0) ? 0 : 1,
                zIndex: 4 - Math.abs(pos),
              }}
              aria-hidden={pos !== 0}
            >
              <div className="pr-carta-giro">
                <div className="pr-lado">
                  <Reves variante={k} />
                </div>
                {pos === 0 && (
                  <div className="pr-lado pr-frente">
                    <CaraDeCarta imagen={imagen} premio={premio} />
                  </div>
                )}
              </div>
            </div>
          )
        })}
      </div>
      {!vuelta && (
        <button
          type="button"
          className={`pr-girar ${fase !== 'quieta' ? 'pr-girando' : ''}`}
          onClick={girar}
          disabled={fase !== 'quieta'}
          aria-label="Girar las cartas"
        >
          <svg className="pr-aro" viewBox="0 0 118 118" aria-hidden>
            <circle cx="59" cy="59" r="55" fill="none" stroke="rgba(255,255,255,0.35)" strokeWidth="4" />
            <circle
              cx="59"
              cy="59"
              r="55"
              fill="none"
              stroke="#ffd23f"
              strokeWidth="4"
              strokeLinecap="round"
              strokeDasharray={`${Math.PI * 110}`}
              strokeDashoffset={`${Math.PI * 110 * (1 - avance)}`}
              transform="rotate(-90 59 59)"
              style={{ transition: 'stroke-dashoffset 0.2s' }}
            />
          </svg>
          <span style={{ display: 'grid', placeItems: 'center' }}>
            <Flechas />
            <span>{fase === 'quieta' ? 'Girar' : '…'}</span>
          </span>
        </button>
      )}
    </>
  )
}

/*
  La raspadita: la cara de la carta tapada con una capa que se raspa
  con el dedo. Con un poco menos de la mitad raspada, se destapa sola.
*/
export function Raspadita({
  imagen,
  premio,
  listo,
  alRevelar,
}: {
  imagen: string | null
  premio: string
  listo: boolean
  alRevelar: () => void
}) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const [raspada, setRaspada] = useState(false)
  const raspando = useRef(false)
  const ultimo = useRef<{ x: number; y: number } | null>(null)
  const cuenta = useRef(0)
  const avisado = useRef(false)

  useEffect(() => {
    let vivo = true
    // La tipografía del cartel tiene que estar cargada antes de dibujarlo.
    const fuentes = document.fonts?.load('28px "Luckiest Guy"') ?? Promise.resolve()
    fuentes.catch(() => undefined).then(() => vivo && tapar())
    return () => {
      vivo = false
    }
  }, [])

  function tapar() {
    const c = lienzo.current
    if (!c) return
    const escala = window.devicePixelRatio || 1
    c.width = c.offsetWidth * escala
    c.height = c.offsetHeight * escala
    const ctx = c.getContext('2d')
    if (!ctx) return
    ctx.scale(escala, escala)
    const w = c.offsetWidth
    const h = c.offsetHeight
    const g = ctx.createLinearGradient(0, 0, w, h)
    g.addColorStop(0, '#f8c9ef')
    g.addColorStop(0.45, '#e767cc')
    g.addColorStop(1, '#b81f95')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, w, h)
    // Huellitas de adorno.
    ctx.fillStyle = 'rgba(255,255,255,0.28)'
    for (let y = 20; y < h; y += 46) {
      for (let x = (y / 46) % 2 ? 30 : 8; x < w; x += 52) {
        ctx.beginPath()
        ctx.ellipse(x, y + 5, 7, 6, 0, 0, Math.PI * 2)
        ctx.fill()
        for (const [dx, dy] of [[-8, -5], [-3, -9], [3, -9], [8, -5]]) {
          ctx.beginPath()
          ctx.ellipse(x + dx, y + dy, 2.8, 3.4, 0, 0, Math.PI * 2)
          ctx.fill()
        }
      }
    }
    ctx.fillStyle = '#fff'
    ctx.shadowColor = 'rgba(61,1,52,0.45)'
    ctx.shadowBlur = 6
    ctx.textAlign = 'center'
    ctx.font = '28px "Luckiest Guy", Ubuntu, sans-serif'
    ctx.fillText('¡RASPÁ ACÁ!', w / 2, h / 2)
    ctx.font = '15px Ubuntu, sans-serif'
    ctx.fillText('con el dedo', w / 2, h / 2 + 26)
  }

  useEffect(() => {
    if (raspada && listo && !avisado.current) {
      avisado.current = true
      const t = window.setTimeout(alRevelar, 500)
      return () => window.clearTimeout(t)
    }
  }, [raspada, listo, alRevelar])

  function punto(e: React.PointerEvent<HTMLCanvasElement>) {
    const r = e.currentTarget.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  function raspar(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!raspando.current || raspada) return
    const ctx = e.currentTarget.getContext('2d')
    if (!ctx) return
    const p = punto(e)
    ctx.globalCompositeOperation = 'destination-out'
    ctx.lineWidth = 42
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    const desde = ultimo.current ?? p
    ctx.moveTo(desde.x, desde.y)
    ctx.lineTo(p.x, p.y)
    ctx.stroke()
    ultimo.current = p
    if (++cuenta.current % 8 === 0) {
      const c = e.currentTarget
      const prop = proporcionRaspada(ctx.getImageData(0, 0, c.width, c.height).data)
      if (prop > 0.45) setRaspada(true)
    }
  }

  return (
    <div className="pr-raspadita">
      <CaraDeCarta imagen={imagen} premio={premio} />
      <canvas
        ref={lienzo}
        className={raspada ? 'pr-raspada' : ''}
        aria-label="Raspá con el dedo para descubrir tu premio"
        onPointerDown={(e) => {
          raspando.current = true
          ultimo.current = punto(e)
          e.currentTarget.setPointerCapture(e.pointerId)
          raspar(e)
        }}
        onPointerMove={raspar}
        onPointerUp={() => {
          raspando.current = false
          ultimo.current = null
        }}
        onPointerCancel={() => {
          raspando.current = false
          ultimo.current = null
        }}
      />
    </div>
  )
}
