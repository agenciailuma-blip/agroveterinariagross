import { useCallback, useEffect, useRef, useState } from 'react'
import { Cartas, CaraDeCarta, Papelitos, Raspadita } from './Final'
import { Icono, Reves } from './Reveses'
import {
  EDADES,
  caraDe,
  esCorrecta,
  faltaEnAlimento,
  faltaEnDatos,
  letraDe,
  opcionesDe,
  type DatosParticipante,
  type EdadMascota,
  type Mascota,
  type Resultado,
  type TriviaPublica,
} from './trivia'
import './promo.css'

/*
  ─────────────────────────────────────────────────────────────
  El juego, tal como lo ve la persona

  Portada → nombre, localidad y WhatsApp → perro, gato u otro →
  cachorro, adulto o senior → las preguntas → las cartas (o la
  raspadita) → el premio con su código.

  No sabe de dónde vienen los datos: la página pública le pasa las
  funciones que hablan con la base, y la vista previa del sistema unas
  que no guardan nada.
  ─────────────────────────────────────────────────────────────
*/

type Paso = 'portada' | 'datos' | 'mascota' | 'edad' | 'alimento' | 'pregunta' | 'final' | 'premio'

const DATOS_VACIOS: DatosParticipante = { nombre: '', localidad: '', whatsapp: '', mascota: '', edad: '', alimento: '', consentimiento: false }

const SUBTITULO_EDAD: Record<EdadMascota, string> = {
  cachorro: 'hasta 1 año',
  adulto: '1 a 7 años',
  senior: 'más de 7',
}

export interface Conexion {
  participar: (datos: DatosParticipante, respuestas: number[]) => Promise<Resultado>
  /** Si ese WhatsApp ya jugó con ese nombre, su premio. */
  consultar: (whatsapp: string, nombre: string) => Promise<Resultado | null>
}

function Tilde() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
      <path d="M5 12.5l4.5 4.5L19 7.5" />
    </svg>
  )
}
function Cruz() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3.4" strokeLinecap="round" aria-hidden>
      <path d="M7 7l10 10M17 7L7 17" />
    </svg>
  )
}

/* Errores que no se arreglan reintentando: se muestra otra salida. */
function sinReintento(mensaje: string): boolean {
  return /ya no está disponible|ya participó|Faltan respuestas|Demasiados intentos|muchas participaciones|cambió mientras jugabas|terminó justo ahora/i.test(mensaje)
}

function mensajeDeError(e: unknown): string {
  const m = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String((e as { message: unknown }).message) : ''
  if (!m || /fetch|network|Failed|timeout|abort/i.test(m)) return 'No hay conexión. Revisá internet y probá de nuevo.'
  if (/ya no está disponible/i.test(m)) return 'La trivia terminó justo ahora. Acercate al stand y contanos.'
  if (/Faltan respuestas|respuestas de m/i.test(m)) return 'La trivia cambió mientras jugabas. Acercate al stand y contanos.'
  return m
}

export default function JuegoTrivia({ trivia, conexion }: { trivia: TriviaPublica; conexion: Conexion }) {
  const [paso, setPaso] = useState<Paso>('portada')
  const [datos, setDatos] = useState<DatosParticipante>(DATOS_VACIOS)
  const [verAviso, setVerAviso] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [indice, setIndice] = useState(0)
  const [respuestas, setRespuestas] = useState<number[]>([])
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [revelado, setRevelado] = useState(false)

  const preguntas = trivia.preguntas
  const totalPasos = 5 + preguntas.length
  const ORDEN: Partial<Record<Paso, number>> = { portada: 0, datos: 1, mascota: 2, edad: 3, alimento: 4 }
  const pasoActual = paso === 'pregunta' ? 5 + indice : ORDEN[paso] ?? totalPasos
  const imagen = caraDe(trivia)

  const enviar = useCallback(
    async (lista: number[]) => {
      setError(null)
      try {
        setResultado(await conexion.participar(datos, lista))
      } catch (e) {
        setError(mensajeDeError(e))
      }
    },
    [conexion, datos],
  )

  const alRevelar = useCallback(() => setRevelado(true), [])

  // Al responder, que la explicación y «Siguiente» queden a la vista.
  const devolucion = useRef<HTMLDivElement>(null)
  const respondidaAhora = paso === 'pregunta' && respuestas[indice] !== undefined
  useEffect(() => {
    if (respondidaAhora) devolucion.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  }, [respondidaAhora, indice])

  async function seguirDeDatos() {
    const falta = faltaEnDatos(datos)
    if (falta) {
      setError(falta)
      return
    }
    setError(null)
    setOcupado(true)
    try {
      const antes = await conexion.consultar(datos.whatsapp, datos.nombre)
      if (antes) {
        setResultado(antes)
        setPaso('premio')
      } else {
        setPaso('mascota')
      }
    } catch (e) {
      setError(mensajeDeError(e))
    } finally {
      setOcupado(false)
    }
  }

  function elegirMascota(m: Mascota) {
    setDatos((d) => ({ ...d, mascota: m }))
    window.setTimeout(() => setPaso('edad'), 220)
  }

  function elegirEdad(e: EdadMascota) {
    setDatos((d) => ({ ...d, edad: e }))
    window.setTimeout(() => setPaso('alimento'), 220)
  }

  function seguirDeAlimento() {
    const falta = faltaEnAlimento(datos.alimento)
    if (falta) {
      setError(falta)
      return
    }
    setError(null)
    if (preguntas.length) {
      setIndice(0)
      setPaso('pregunta')
    } else {
      setPaso('final')
      void enviar([])
    }
  }

  function responder(i: number) {
    if (respuestas[indice] !== undefined) return
    const nuevas = [...respuestas]
    nuevas[indice] = i
    setRespuestas(nuevas)
  }

  function siguientePregunta() {
    if (indice + 1 < preguntas.length) {
      setIndice(indice + 1)
    } else {
      setPaso('final')
      void enviar(respuestas)
    }
  }

  const volverA: Partial<Record<Paso, Paso>> = { datos: 'portada', mascota: 'datos', edad: 'mascota', alimento: 'edad' }
  const anterior = volverA[paso]

  const cabecera = (
    <>
      <div className="pr-cabecera">
        <img src="/marca/correo-isotipo-blanco.png" alt="" />
        <span>Agroveterinaria Gross</span>
      </div>
      {paso !== 'premio' && (
        <div className="pr-avance" role="progressbar" aria-valuemin={0} aria-valuemax={totalPasos} aria-valuenow={pasoActual}>
          <div style={{ width: `${Math.round((pasoActual / totalPasos) * 100)}%` }} />
        </div>
      )}
      {anterior && (
        <div style={{ width: '100%', maxWidth: 440, margin: '-6px 0 8px' }}>
          <button
            type="button"
            className="pr-volver"
            onClick={() => {
              setError(null)
              setPaso(anterior)
            }}
          >
            ‹ Volver
          </button>
        </div>
      )}
    </>
  )

  if (paso === 'portada') {
    return (
      <div className="pr-raiz">
        {cabecera}
        <div className="pr-abanico" aria-hidden>
          {[4, 0, 1].map((v) => (
            <Reves key={v} variante={v} />
          ))}
        </div>
        <div className="pr-tarjeta">
          <h1 className="pr-titulo">{trivia.titulo || '¡Jugá y ganá!'}</h1>
          {trivia.texto && <p className="pr-texto">{trivia.texto}</p>}
          <button type="button" className="pr-boton" onClick={() => setPaso('datos')}>
            ¡Empezar!
          </button>
        </div>
      </div>
    )
  }

  if (paso === 'datos') {
    const cambiar = (campo: keyof DatosParticipante) => (e: React.ChangeEvent<HTMLInputElement>) => {
      const v = campo === 'consentimiento' ? e.target.checked : e.target.value
      setDatos((d) => ({ ...d, [campo]: v }))
      setError(null)
    }
    return (
      <div className="pr-raiz">
        {cabecera}
        <form
          className="pr-tarjeta"
          onSubmit={(e) => {
            e.preventDefault()
            void seguirDeDatos()
          }}
          noValidate
        >
          <h1 className="pr-titulo">Contanos de vos</h1>
          <label className="pr-etiqueta" htmlFor="pr-nombre">Nombre</label>
          <input id="pr-nombre" className="pr-campo" value={datos.nombre} onChange={cambiar('nombre')} autoComplete="given-name" maxLength={80} />
          <label className="pr-etiqueta" htmlFor="pr-localidad">Localidad</label>
          <input id="pr-localidad" className="pr-campo" value={datos.localidad} onChange={cambiar('localidad')} autoComplete="address-level2" maxLength={80} />
          <label className="pr-etiqueta" htmlFor="pr-wa">WhatsApp</label>
          <input
            id="pr-wa"
            className="pr-campo"
            value={datos.whatsapp}
            onChange={cambiar('whatsapp')}
            inputMode="tel"
            autoComplete="tel-national"
            placeholder="3755 123456"
            maxLength={24}
          />
          <p className="pr-ayuda">Característica y número, sin el 0 ni el 15. Si es de otro país, empezá con +.</p>
          <label className="pr-casilla">
            <input type="checkbox" checked={datos.consentimiento} onChange={cambiar('consentimiento')} />
            <span>
              Acepto que Agroveterinaria Gross me contacte por WhatsApp.{' '}
              <button type="button" className="pr-enlace" onClick={() => setVerAviso((v) => !v)}>
                {verAviso ? 'Ocultar' : 'Ver aviso'}
              </button>
            </span>
          </label>
          {verAviso && (
            <p className="pr-aviso">
              Tus datos los usa sólo Agroveterinaria Gross (Oberá, Misiones) para esta promo y para contarte novedades por
              WhatsApp. No se los damos a nadie. Podés pedir verlos, corregirlos o que los borremos cuando quieras,
              escribiéndonos o acercándote al local.
            </p>
          )}
          {error && <p className="pr-error" role="alert">{error}</p>}
          <button type="submit" className="pr-boton" disabled={ocupado} style={{ marginTop: 8 }}>
            {ocupado ? 'Un momento…' : 'Siguiente'}
          </button>
        </form>
      </div>
    )
  }

  if (paso === 'mascota') {
    return (
      <div className="pr-raiz">
        {cabecera}
        <div className="pr-tarjeta">
          <h1 className="pr-titulo">¿Quién te acompaña?</h1>
          <div className="pr-opciones-grandes">
            {(['perro', 'gato', 'otro'] as Mascota[]).map((m) => (
              <button key={m} type="button" className={`pr-opcion-grande ${datos.mascota === m ? 'pr-elegida' : ''}`} onClick={() => elegirMascota(m)}>
                <Icono que={m} />
                {m === 'perro' ? 'Perro' : m === 'gato' ? 'Gato' : 'Otro'}
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (paso === 'edad') {
    const tam: Record<EdadMascota, number> = { cachorro: 44, adulto: 54, senior: 64 }
    return (
      <div className="pr-raiz">
        {cabecera}
        <div className="pr-tarjeta">
          <h1 className="pr-titulo">¿Qué edad tiene?</h1>
          <div className="pr-opciones-grandes">
            {(['cachorro', 'adulto', 'senior'] as EdadMascota[]).map((e) => (
              <button key={e} type="button" className={`pr-opcion-grande ${datos.edad === e ? 'pr-elegida' : ''}`} onClick={() => elegirEdad(e)}>
                <span style={{ height: 64, display: 'grid', placeItems: 'center' }}>
                  <svg viewBox="70 110 60 60" width={tam[e]} height={tam[e]} aria-hidden style={{ background: '#8d0b7b', borderRadius: '50%', padding: 6 }}>
                    <g fill="#fff">
                      <ellipse cx="100" cy="148" rx="13" ry="11" />
                      <ellipse cx="85" cy="133" rx="5" ry="6.5" />
                      <ellipse cx="94.5" cy="126" rx="5" ry="6.5" />
                      <ellipse cx="105.5" cy="126" rx="5" ry="6.5" />
                      <ellipse cx="115" cy="133" rx="5" ry="6.5" />
                    </g>
                  </svg>
                </span>
                {EDADES[e]}
                <small>{SUBTITULO_EDAD[e]}</small>
              </button>
            ))}
          </div>
        </div>
      </div>
    )
  }

  if (paso === 'alimento') {
    return (
      <div className="pr-raiz">
        {cabecera}
        <form
          className="pr-tarjeta"
          onSubmit={(e) => {
            e.preventDefault()
            seguirDeAlimento()
          }}
          noValidate
        >
          <h1 className="pr-titulo">¿Qué alimento le das?</h1>
          <label className="pr-etiqueta" htmlFor="pr-alimento">Lo que come hoy tu mascota</label>
          <input
            id="pr-alimento"
            className="pr-campo"
            value={datos.alimento}
            onChange={(e) => {
              setDatos((d) => ({ ...d, alimento: e.target.value }))
              setError(null)
            }}
            placeholder="Marca y tipo, si te acordás"
            autoComplete="off"
            maxLength={120}
            autoFocus
          />
          {error && <p className="pr-error" role="alert">{error}</p>}
          <button type="submit" className="pr-boton" style={{ marginTop: 8 }}>
            Siguiente
          </button>
        </form>
      </div>
    )
  }

  if (paso === 'pregunta') {
    const p = preguntas[indice]
    const elegida = respuestas[indice]
    const respondida = elegida !== undefined
    const bien = respondida && esCorrecta(p, elegida)
    const opciones = opcionesDe(p)
    return (
      <div className="pr-raiz">
        {cabecera}
        <div key={indice} className={`pr-tarjeta ${respondida ? (bien ? 'pr-bien' : 'pr-mal') : ''}`} style={{ position: 'relative', overflow: 'hidden' }}>
          {respondida && bien && <Papelitos cantidad={26} chicos />}
          <p className="pr-numero-pregunta">
            Pregunta {indice + 1} de {preguntas.length}
          </p>
          <h1 className="pr-pregunta">{p.texto}</h1>
          <div className={`pr-respuestas ${p.tipo === 'si_no' ? 'pr-si-no' : ''}`}>
            {opciones.map((o, i) => {
              const clase = !respondida
                ? ''
                : i === p.correcta
                  ? 'pr-correcta'
                  : i === elegida
                    ? 'pr-equivocada'
                    : 'pr-apagada'
              return (
                <button key={i} type="button" className={`pr-respuesta ${clase}`} onClick={() => responder(i)} disabled={respondida}>
                  {p.tipo === 'opciones' && <span className="pr-letra">{letraDe(i)}</span>}
                  <span style={{ minWidth: 0 }}>{o}</span>
                </button>
              )
            })}
          </div>
          {respondida && (
            <>
              <div className="pr-devolucion" role="status" ref={devolucion}>
                <span className="pr-sello">{bien ? <Tilde /> : <Cruz />}</span>
                <div>
                  <strong>{bien ? '¡Bien!' : '¡Casi!'}</strong>
                  {(bien ? p.acierto : p.error) && <p>{bien ? p.acierto : p.error}</p>}
                </div>
              </div>
              <button type="button" className={`pr-boton ${bien ? 'pr-boton-verde' : ''}`} onClick={siguientePregunta}>
                {indice + 1 < preguntas.length ? 'Siguiente' : '¡A jugar!'}
              </button>
            </>
          )}
        </div>
      </div>
    )
  }

  if (paso === 'final') {
    return (
      <div className="pr-raiz">
        {cabecera}
        <div className="pr-final">
          {!revelado && (
            <h1 className="pr-titulo pr-titulo-blanco">
              {trivia.final === 'raspadita' ? '¡Raspá y ganá!' : '¡Girá y ganá!'}
            </h1>
          )}
          {revelado && <h1 className="pr-titulo pr-titulo-blanco">¡Ganaste!</h1>}
          {trivia.final === 'raspadita' ? (
            <Raspadita imagen={imagen} premio={trivia.premio} listo={!!resultado} alRevelar={alRevelar} />
          ) : (
            <Cartas imagen={imagen} premio={trivia.premio} listo={!!resultado} alRevelar={alRevelar} />
          )}
          {!revelado && !error && (
            <p className="pr-pista">{trivia.final === 'raspadita' ? 'Raspá con el dedo para descubrir tu premio.' : 'Tocá el botón y mirá qué carta te toca.'}</p>
          )}
          {error && (
            <div className="pr-tarjeta" style={{ marginTop: 8 }}>
              <p className="pr-error" role="alert">{error}</p>
              {!sinReintento(error) && (
                <button type="button" className="pr-boton" onClick={() => void enviar(respuestas)}>
                  Probar de nuevo
                </button>
              )}
            </div>
          )}
          {revelado && resultado && <Premio resultado={resultado} retiro={trivia.retiro} />}
        </div>
        {revelado && <Papelitos />}
      </div>
    )
  }

  // paso === 'premio': ya había jugado.
  return (
    <div className="pr-raiz">
      {cabecera}
      <div className="pr-final">
        <h1 className="pr-titulo pr-titulo-blanco" style={{ marginTop: 12 }}>¡Ya participaste!</h1>
        <p className="pr-pista">Este es el premio que ganaste:</p>
        <div style={{ position: 'relative', width: 180, height: 270, margin: '4px 0 16px', borderRadius: 16, overflow: 'hidden', boxShadow: '0 14px 26px rgba(20,0,15,.4)' }}>
          <CaraDeCarta imagen={imagen} premio={resultado?.premio ?? trivia.premio} />
        </div>
        {resultado && <Premio resultado={resultado} retiro={trivia.retiro} />}
      </div>
    </div>
  )
}

function Premio({ resultado, retiro }: { resultado: Resultado; retiro: string }) {
  return (
    <div className="pr-premio">
      {resultado.premio.trim() && (
        <p style={{ fontSize: 18 }}>
          Te llevás: <strong>{resultado.premio}</strong>
        </p>
      )}
      <div className="pr-codigo" aria-label={`Tu código es ${resultado.codigo.split('').join(' ')}`}>
        {resultado.codigo}
      </div>
      <p>{retiro || 'Mostrá esta pantalla para retirar tu premio.'}</p>
    </div>
  )
}
