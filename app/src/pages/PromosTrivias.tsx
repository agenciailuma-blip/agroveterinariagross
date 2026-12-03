import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import QRCode from 'qrcode'
import { useAuth } from '@/auth/AuthProvider'
import { confirmar } from '@/components/Dialogo'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import Paginador from '@/components/Paginador'
import { boton, botonChico, campo, tarjeta } from '@/estilos'
import { abrirEnlaceAfuera } from '@/lib/escritorio'
import { enCastellano } from '@/lib/errores'
import { bajarListado } from '@/lib/importacion/exportar'
import { useOrden } from '@/lib/useOrden'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import {
  guardarTrivia,
  listarParticipaciones,
  listarTrivias,
  marcarEntregado,
  subirCara,
  triviaVacia,
  type DatosTrivia,
  type Participacion,
  type Trivia,
  type TriviaConCuentas,
} from '@/lib/api/promos'
import JuegoTrivia from '@/promo/JuegoTrivia'
import { CaraDeCarta } from '@/promo/Final'
import { conexionDePrueba } from '@/promo/ejemplo'
import {
  EDADES,
  ESTADOS,
  MASCOTAS,
  cambiarTipo,
  enlacePublico,
  enlaceWhatsapp,
  faltaEnPregunta,
  letraDe,
  preguntaVacia,
  slugDesde,
  slugValido,
  whatsappLegible,
  type EstadoTrivia,
  type Pregunta,
  normalizarWhatsapp,
} from '@/promo/trivia'

/*
  ─────────────────────────────────────────────────────────────
  Promos › Trivias

  Se arma la trivia (portada, preguntas, la carta y el premio), se
  activa y se comparte el enlace o el QR. Mientras se juega, acá se ve
  quién participó, se le escribe por WhatsApp y se marca el premio
  entregado. Spec: docs/specs/2026-12-03 Promos - Trivia con cartas.md
  ─────────────────────────────────────────────────────────────
*/

const COLOR_ESTADO: Record<EstadoTrivia, string> = {
  borrador: 'bg-piedra-100 text-piedra-600',
  activa: 'bg-verde-100 text-verde-700',
  cerrada: 'bg-marca-50 text-marca-700',
}

function fechaCorta(iso: string): string {
  return new Date(iso).toLocaleString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function Estado({ estado }: { estado: EstadoTrivia }) {
  return <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${COLOR_ESTADO[estado]}`}>{ESTADOS[estado]}</span>
}

type Abierta = { id: string; datos: DatosTrivia; nueva: boolean }

export default function PromosTrivias() {
  const { tienePermiso } = useAuth()
  const puede = tienePermiso('promos.administrar')
  const [abierta, setAbierta] = useState<Abierta | null>(null)

  const trivias = useQuery({ queryKey: ['promos-trivias'], queryFn: listarTrivias, enabled: puede })

  if (!puede) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">No tenés permiso para ver las promos.</p>
    )
  }

  if (abierta) {
    return <Detalle abierta={abierta} alCerrar={() => setAbierta(null)} alGuardar={(t) => setAbierta({ id: t.id, datos: datosDe(t), nueva: false })} />
  }

  return (
    <ListaDeTrivias
      trivias={trivias.data}
      cargando={trivias.isLoading}
      error={trivias.error ? enCastellano(trivias.error) : null}
      alAbrir={(t) => setAbierta({ id: t.id, datos: datosDe(t), nueva: false })}
      alCrear={() => setAbierta({ id: crypto.randomUUID(), datos: triviaVacia(), nueva: true })}
    />
  )
}

function datosDe(t: Trivia): DatosTrivia {
  return {
    slug: t.slug,
    nombre: t.nombre,
    estado: t.estado,
    titulo: t.titulo,
    texto: t.texto,
    final: t.final,
    premio: t.premio,
    retiro: t.retiro,
    imagen_cara: t.imagen_cara,
    preguntas: t.preguntas ?? [],
  }
}

// ───────────────────────────────────────────────────────────────
// La lista
// ───────────────────────────────────────────────────────────────

function ListaDeTrivias({
  trivias,
  cargando,
  error,
  alAbrir,
  alCrear,
}: {
  trivias: TriviaConCuentas[] | undefined
  cargando: boolean
  error: string | null
  alAbrir: (t: TriviaConCuentas) => void
  alCrear: () => void
}) {
  const orden = useOrden('promos-trivias', trivias, {
    nombre: (t) => t.nombre,
    estado: (t) => t.estado,
    participantes: (t) => t.participantes,
    entregados: (t) => t.entregados,
    creada: (t) => t.creado_en,
  })
  const vista = usePaginaEnPantalla('promos-trivias', orden.filas, [orden.orden])

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-tinta">Trivias</h1>
          <p className="text-sm text-piedra-600">Preguntas, datos de la persona y una carta con premio al final.</p>
        </div>
        <button type="button" className={boton.principal} onClick={alCrear}>
          Nueva trivia
        </button>
      </div>

      {error && <p className="text-sm text-red-700">No se pudieron traer las trivias: {error}</p>}

      <div className={`${tarjeta} overflow-hidden`}>
        {cargando ? (
          <p className="px-4 py-6 text-sm text-piedra-600">Cargando…</p>
        ) : !trivias?.length ? (
          <div className="px-4 py-10 text-center">
            <p className="text-sm text-piedra-600">Todavía no hay trivias.</p>
            <button type="button" className={`${boton.secundario} mt-3`} onClick={alCrear}>
              Armar la primera
            </button>
          </div>
        ) : (
          <>
            <table className="w-full table-fixed text-sm">
              <thead className="bg-piedra-50 text-left text-xs text-piedra-600">
                <tr>
                  <EncabezadoOrdenable columna="nombre" orden={orden} className="px-3 py-2 font-medium">
                    Trivia
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="estado" orden={orden} className="w-24 px-3 py-2 font-medium">
                    Estado
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="participantes" orden={orden} derecha className="w-28 px-3 py-2 text-right font-medium">
                    Jugaron
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="entregados" orden={orden} derecha className="hidden w-28 px-3 py-2 text-right font-medium md:table-cell">
                    Retiraron
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="creada" orden={orden} className="hidden w-40 px-3 py-2 font-medium md:table-cell">
                    Creada
                  </EncabezadoOrdenable>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {vista.filas.map((t) => (
                  <tr key={t.id} className="cursor-pointer hover:bg-marca-50/50" onClick={() => alAbrir(t)}>
                    <td className="px-3 py-2.5">
                      <button type="button" className="block max-w-full truncate text-left font-medium text-tinta hover:text-marca-700" onClick={() => alAbrir(t)}>
                        {t.nombre}
                      </button>
                      <span className="block truncate text-xs text-piedra-500">/promo/{t.slug}</span>
                    </td>
                    <td className="px-3 py-2.5">
                      <Estado estado={t.estado} />
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{t.participantes.toLocaleString('es-AR')}</td>
                    <td className="hidden px-3 py-2.5 text-right tabular-nums md:table-cell">{t.entregados.toLocaleString('es-AR')}</td>
                    <td className="hidden px-3 py-2.5 text-piedra-600 md:table-cell">{fechaCorta(t.creado_en)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <Paginador pagina={vista.pagina} total={vista.total} className="border-t border-borde" />
          </>
        )}
      </div>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────
// Una trivia: armarla y ver quién participó
// ───────────────────────────────────────────────────────────────

function Detalle({ abierta, alCerrar, alGuardar }: { abierta: Abierta; alCerrar: () => void; alGuardar: (t: Trivia) => void }) {
  const qc = useQueryClient()
  const [datos, setDatos] = useState<DatosTrivia>(abierta.datos)
  const [solapa, setSolapa] = useState<'armar' | 'participantes'>(abierta.nueva || abierta.datos.estado === 'borrador' ? 'armar' : 'participantes')
  const [slugTocado, setSlugTocado] = useState(!abierta.nueva)
  const [previa, setPrevia] = useState(false)
  const [qr, setQr] = useState(false)
  const [copiado, setCopiado] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [guardado, setGuardado] = useState<string | null>(null)

  // Lo último guardado, para saber si hay cambios sin guardar.
  const original = useRef(JSON.stringify(abierta.datos))
  const cambiado = JSON.stringify(datos) !== original.current
  const yaGuardada = !abierta.nueva

  const guardar = useMutation({
    mutationFn: (d: DatosTrivia) => guardarTrivia(abierta.id, d),
    onSuccess: (t) => {
      original.current = JSON.stringify(datosDe(t))
      setDatos(datosDe(t))
      // Ya guardada, la dirección no sigue al nombre: el QR no cambia solo.
      setSlugTocado(true)
      setError(null)
      setGuardado(t.estado === 'activa' ? 'Guardada y activa: el enlace ya funciona.' : t.estado === 'cerrada' ? 'Guardada. Está cerrada: el enlace avisa que terminó.' : 'Guardada como borrador: el enlace todavía no funciona.')
      window.setTimeout(() => setGuardado(null), 4000)
      void qc.invalidateQueries({ queryKey: ['promos-trivias'] })
      alGuardar(t)
    },
    onError: (e) => setError(enCastellano(e)),
  })

  function cambiar<K extends keyof DatosTrivia>(clave: K, valor: DatosTrivia[K]) {
    setDatos((d) => {
      const nuevo = { ...d, [clave]: valor }
      if (clave === 'nombre' && !slugTocado) nuevo.slug = slugDesde(String(valor))
      return nuevo
    })
    setError(null)
  }

  function problemas(d: DatosTrivia): string | null {
    if (!d.nombre.trim()) return 'Falta el nombre de la trivia.'
    if (!slugValido(d.slug)) return 'La dirección va en minúsculas, sin espacios ni acentos, de 3 a 60 letras (por ejemplo «evento-diciembre»).'
    for (const [i, p] of d.preguntas.entries()) {
      const f = faltaEnPregunta(p)
      if (f) return `Pregunta ${i + 1}: ${f}.`
    }
    if (d.estado === 'activa' && d.preguntas.length === 0) return 'Para activarla, cargá al menos una pregunta.'
    return null
  }

  function enviar(d: DatosTrivia) {
    const p = problemas(d)
    if (p) {
      setError(p)
      setSolapa('armar')
      return
    }
    guardar.mutate(d)
  }

  async function volver() {
    if (cambiado && !(await confirmar({ titulo: 'Hay cambios sin guardar', detalle: 'Si volvés, se pierden.', aceptar: 'Volver igual', peligro: true }))) return
    alCerrar()
  }

  async function copiar() {
    try {
      await navigator.clipboard.writeText(enlacePublico(datos.slug))
      setCopiado(true)
      window.setTimeout(() => setCopiado(false), 2000)
    } catch {
      setError('No se pudo copiar. El enlace es: ' + enlacePublico(datos.slug))
    }
  }

  const enlaceListo = yaGuardada && slugValido(datos.slug) && !cambiado

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <button type="button" className="text-sm text-marca-700 hover:underline" onClick={() => void volver()}>
            ‹ Trivias
          </button>
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-semibold text-tinta">
            <span className="min-w-0 break-words">{datos.nombre || 'Nueva trivia'}</span>
            <Estado estado={datos.estado} />
          </h1>
          {yaGuardada && <p className="break-all text-xs text-piedra-500">{enlacePublico(datos.slug)}</p>}
          {yaGuardada && datos.estado !== 'activa' && (
            <p className="mt-1 text-xs font-medium text-[#a8550f]">
              {datos.estado === 'borrador'
                ? 'Todavía no está activa: el enlace y el QR no funcionan hasta que la actives.'
                : 'Está cerrada: el enlace avisa que la trivia terminó.'}
            </p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={boton.secundario} onClick={() => setPrevia(true)}>
            Vista previa
          </button>
          <button type="button" className={boton.secundario} onClick={() => void copiar()} disabled={!enlaceListo} title={enlaceListo ? undefined : 'Guardá los cambios primero'}>
            {copiado ? '¡Copiado!' : 'Copiar enlace'}
          </button>
          <button type="button" className={boton.secundario} onClick={() => setQr(true)} disabled={!enlaceListo} title={enlaceListo ? undefined : 'Guardá los cambios primero'}>
            QR
          </button>
        </div>
      </div>

      {yaGuardada && (
        <div className="flex gap-1 border-b border-borde">
          {(['participantes', 'armar'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSolapa(s)}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                solapa === s ? 'border-marca-700 text-marca-700' : 'border-transparent text-piedra-600 hover:text-tinta'
              }`}
            >
              {s === 'armar' ? 'Armar' : 'Participantes'}
            </button>
          ))}
        </div>
      )}

      {solapa === 'participantes' && yaGuardada ? (
        <Participantes triviaId={abierta.id} nombre={datos.nombre} />
      ) : (
        <Editor
          datos={datos}
          triviaId={abierta.id}
          cambiar={cambiar}
          alTocarSlug={() => setSlugTocado(true)}
          slugGuardado={yaGuardada ? (JSON.parse(original.current) as DatosTrivia).slug : null}
        />
      )}

      {solapa === 'armar' && (
        <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center gap-3 border-t border-borde bg-papel/95 px-4 py-3 backdrop-blur sm:mx-0 sm:rounded-xl sm:border sm:bg-white">
          <button type="button" className={boton.principal} onClick={() => enviar(datos)} disabled={guardar.isPending || (!cambiado && yaGuardada)}>
            {guardar.isPending ? 'Guardando…' : 'Guardar'}
          </button>
          {datos.estado !== 'activa' && (
            <button
              type="button"
              className={boton.secundario}
              disabled={guardar.isPending}
              onClick={() => {
                const d = { ...datos, estado: 'activa' as const }
                enviar(d)
              }}
            >
              {datos.estado === 'cerrada' ? 'Guardar y reactivar' : 'Guardar y activar'}
            </button>
          )}
          {datos.estado === 'activa' && (
            <button
              type="button"
              className={boton.suave}
              disabled={guardar.isPending}
              onClick={async () => {
                if (!(await confirmar({ titulo: '¿Cerrar la trivia?', detalle: `El enlace va a decir que terminó, y quien esté jugando ahora no va a poder terminar. Se puede volver a activar.${cambiado ? ' También se guardan los cambios que hiciste.' : ''}`, aceptar: 'Cerrar' }))) return
                const d = { ...datos, estado: 'cerrada' as const }
                enviar(d)
              }}
            >
              Cerrar trivia
            </button>
          )}
          {cambiado && !guardar.isPending && <span className="text-xs text-piedra-600">Cambios sin guardar</span>}
          {guardado && <span className="text-xs text-verde-700">{guardado}</span>}
          {error && (
            <p role="alert" className="basis-full text-sm text-red-700">
              {error}
            </p>
          )}
        </div>
      )}
      {solapa !== 'armar' && error && <p role="alert" className="text-sm text-red-700">{error}</p>}

      {previa && <VistaPrevia datos={datos} alCerrar={() => setPrevia(false)} />}
      {qr && <VentanaQr slug={datos.slug} nombre={datos.nombre} activa={datos.estado === 'activa'} alCerrar={() => setQr(false)} />}
    </div>
  )
}

// ───────────────────────────────────────────────────────────────
// El editor
// ───────────────────────────────────────────────────────────────

function Bloque({ titulo, children, detalle }: { titulo: string; detalle?: string; children: React.ReactNode }) {
  return (
    <section className={`${tarjeta} p-4`}>
      <h2 className="font-semibold text-tinta">{titulo}</h2>
      {detalle && <p className="mb-3 text-xs text-piedra-600">{detalle}</p>}
      <div className={detalle ? '' : 'mt-3'}>{children}</div>
    </section>
  )
}

function Etiqueta({ texto, children }: { texto: string; children: React.ReactNode }) {
  return (
    <label className="block text-sm">
      <span className="mb-1 block font-medium text-tinta">{texto}</span>
      {children}
    </label>
  )
}

function Editor({
  datos,
  triviaId,
  cambiar,
  alTocarSlug,
  slugGuardado,
}: {
  datos: DatosTrivia
  triviaId: string
  cambiar: <K extends keyof DatosTrivia>(clave: K, valor: DatosTrivia[K]) => void
  alTocarSlug: () => void
  /** La dirección con la que está guardada (null si es nueva). */
  slugGuardado: string | null
}) {
  const [subiendo, setSubiendo] = useState(false)
  const [errorImagen, setErrorImagen] = useState<string | null>(null)

  function cambiarPregunta(i: number, p: Pregunta) {
    cambiar('preguntas', datos.preguntas.map((x, j) => (j === i ? p : x)))
  }
  function mover(i: number, d: -1 | 1) {
    const lista = [...datos.preguntas]
    const j = i + d
    if (j < 0 || j >= lista.length) return
    ;[lista[i], lista[j]] = [lista[j], lista[i]]
    cambiar('preguntas', lista)
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0 space-y-4">
        <Bloque titulo="Datos">
          <div className="grid gap-3 sm:grid-cols-2">
            <Etiqueta texto="Nombre (para ustedes)">
              <input className={campo} value={datos.nombre} onChange={(e) => cambiar('nombre', e.target.value)} placeholder="Evento de diciembre" maxLength={120} />
            </Etiqueta>
            <Etiqueta texto="Dirección del enlace">
              <div className="flex min-w-0 items-center rounded-lg border border-borde focus-within:border-marca-500">
                <span className="shrink-0 pl-2.5 text-sm text-piedra-500">/promo/</span>
                <input
                  className="min-w-0 flex-1 rounded-lg px-1 py-1.5 text-sm text-tinta outline-none"
                  value={datos.slug}
                  onChange={(e) => {
                    alTocarSlug()
                    cambiar('slug', e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '-'))
                  }}
                  placeholder="evento-diciembre"
                  maxLength={60}
                />
              </div>
              {slugGuardado && datos.slug !== slugGuardado && (
                <span className="mt-1 block text-xs font-medium text-[#a8550f]">
                  Si la cambiás, el enlace y el QR que ya compartiste dejan de funcionar.
                </span>
              )}
            </Etiqueta>
          </div>
        </Bloque>

        <Bloque titulo="Portada" detalle="Lo primero que ve la persona al abrir el enlace.">
          <div className="space-y-3">
            <Etiqueta texto="Título">
              <input className={campo} value={datos.titulo} onChange={(e) => cambiar('titulo', e.target.value)} maxLength={120} />
            </Etiqueta>
            <Etiqueta texto="Texto">
              <textarea className={`${campo} min-h-20`} value={datos.texto} onChange={(e) => cambiar('texto', e.target.value)} maxLength={1000} />
            </Etiqueta>
          </div>
        </Bloque>

        <Bloque titulo={`Preguntas (${datos.preguntas.length})`} detalle="Después de los datos de la persona y su mascota. Acierte o no, ve la explicación y sigue.">
          {datos.estado === 'activa' && (
            <p className="mb-3 text-xs font-medium text-[#a8550f]">
              Está activa: si agregás o quitás preguntas, a quien esté jugando ahora no le va a dejar terminar.
            </p>
          )}
          <div className="space-y-3">
            {datos.preguntas.map((p, i) => (
              <EditorDePregunta
                key={i}
                numero={i + 1}
                pregunta={p}
                cambiar={(q) => cambiarPregunta(i, q)}
                subir={i > 0 ? () => mover(i, -1) : undefined}
                bajar={i < datos.preguntas.length - 1 ? () => mover(i, 1) : undefined}
                quitar={async () => {
                  if (p.texto.trim() && !(await confirmar({ titulo: `¿Quitar la pregunta ${i + 1}?`, aceptar: 'Quitar', peligro: true }))) return
                  cambiar('preguntas', datos.preguntas.filter((_, j) => j !== i))
                }}
              />
            ))}
            <div className="flex flex-wrap gap-2">
              <button type="button" className={botonChico.secundario} onClick={() => cambiar('preguntas', [...datos.preguntas, preguntaVacia('si_no')])} disabled={datos.preguntas.length >= 30}>
                + Pregunta de sí o no
              </button>
              <button type="button" className={botonChico.secundario} onClick={() => cambiar('preguntas', [...datos.preguntas, preguntaVacia('opciones')])} disabled={datos.preguntas.length >= 30}>
                + Pregunta con opciones
              </button>
            </div>
          </div>
        </Bloque>

        <Bloque titulo="Final y premio">
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {(['cartas', 'raspadita'] as const).map((f) => (
                <label key={f} className={`flex cursor-pointer items-center gap-2 rounded-lg px-3 py-2 text-sm ring-1 ${datos.final === f ? 'bg-marca-50 ring-marca-500' : 'ring-borde'}`}>
                  <input type="radio" name="final" checked={datos.final === f} onChange={() => cambiar('final', f)} className="accent-marca-700" />
                  {f === 'cartas' ? 'Cartas que giran' : 'Raspadita'}
                </label>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Etiqueta texto="Premio (opcional)">
                <input className={campo} value={datos.premio} onChange={(e) => cambiar('premio', e.target.value)} maxLength={80} placeholder="Vacío si ya está en la imagen" />
              </Etiqueta>
              <Etiqueta texto="Cómo se retira">
                <input className={campo} value={datos.retiro} onChange={(e) => cambiar('retiro', e.target.value)} maxLength={300} />
              </Etiqueta>
            </div>
          </div>
        </Bloque>
      </div>

      <aside className="min-w-0 space-y-4">
        <Bloque titulo="Cara de la carta" detalle="Lo que se ve al dar vuelta la carta. Ideal: 1200 × 1800 px (vertical, proporción 2:3), JPG o PNG de hasta 2 MB. Si tiene otra forma, se recorta al centro; lo importante, lejos de los bordes.">
          <div className="mx-auto w-40">
            <div className="relative aspect-[2/3] overflow-hidden rounded-xl shadow ring-1 ring-borde">
              <CaraDeCarta imagen={datos.imagen_cara} premio={datos.premio} />
            </div>
          </div>
          <div className="mt-3 flex flex-wrap justify-center gap-2">
            <label className={`${botonChico.secundario} cursor-pointer`}>
              {subiendo ? 'Subiendo…' : datos.imagen_cara ? 'Cambiar imagen' : 'Subir imagen'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                disabled={subiendo}
                onChange={async (e) => {
                  const archivo = e.target.files?.[0]
                  e.target.value = ''
                  if (!archivo) return
                  setSubiendo(true)
                  setErrorImagen(null)
                  try {
                    cambiar('imagen_cara', await subirCara(triviaId, archivo))
                  } catch (err) {
                    setErrorImagen(enCastellano(err))
                  } finally {
                    setSubiendo(false)
                  }
                }}
              />
            </label>
            {datos.imagen_cara && (
              <button type="button" className={botonChico.suave} onClick={() => cambiar('imagen_cara', null)}>
                Quitar
              </button>
            )}
          </div>
          {errorImagen && <p className="mt-2 text-xs text-red-700">{errorImagen}</p>}
        </Bloque>
      </aside>
    </div>
  )
}

function EditorDePregunta({
  numero,
  pregunta: p,
  cambiar,
  subir,
  bajar,
  quitar,
}: {
  numero: number
  pregunta: Pregunta
  cambiar: (p: Pregunta) => void
  subir?: () => void
  bajar?: () => void
  quitar: () => void
}) {
  const opciones = p.tipo === 'si_no' ? ['Sí', 'No'] : (p.opciones ?? [])
  return (
    <div className="rounded-xl bg-piedra-50 p-3 ring-1 ring-borde">
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold text-marca-700">Pregunta {numero}</span>
        <select
          className="rounded-lg border border-borde bg-white px-2 py-1 text-xs"
          value={p.tipo}
          onChange={(e) => cambiar(cambiarTipo(p, e.target.value as Pregunta['tipo']))}
          aria-label="Tipo de pregunta"
        >
          <option value="si_no">Sí o no</option>
          <option value="opciones">Varias opciones</option>
        </select>
        <span className="ml-auto flex gap-1">
          <button type="button" className={botonChico.suave} onClick={subir} disabled={!subir} aria-label="Subir">↑</button>
          <button type="button" className={botonChico.suave} onClick={bajar} disabled={!bajar} aria-label="Bajar">↓</button>
          <button type="button" className={botonChico.suave} onClick={quitar}>Quitar</button>
        </span>
      </div>
      <textarea
        className={`${campo} min-h-14 bg-white`}
        value={p.texto}
        onChange={(e) => cambiar({ ...p, texto: e.target.value })}
        placeholder="¿Qué porcentaje de sus envases se puede reciclar?"
        maxLength={300}
        aria-label="Pregunta"
      />
      <p className="mb-1 mt-2 text-xs text-piedra-600">Marcá la respuesta correcta:</p>
      <div className="space-y-1.5">
        {opciones.map((o, i) => (
          <div key={i} className="flex min-w-0 items-center gap-2">
            <input
              type="radio"
              name={`correcta-${numero}`}
              checked={p.correcta === i}
              onChange={() => cambiar({ ...p, correcta: i })}
              className="h-4 w-4 shrink-0 accent-verde-600"
              aria-label={`Correcta: ${o || letraDe(i)}`}
            />
            {p.tipo === 'si_no' ? (
              <span className="text-sm">{o}</span>
            ) : (
              <>
                <span className="w-4 shrink-0 text-sm text-piedra-500">{letraDe(i)})</span>
                <input
                  className={`${campo} min-w-0 bg-white`}
                  value={o}
                  onChange={(e) => cambiar({ ...p, opciones: opciones.map((x, j) => (j === i ? e.target.value : x)) })}
                  maxLength={150}
                  aria-label={`Opción ${letraDe(i)}`}
                />
                <button
                  type="button"
                  className="shrink-0 px-1 text-piedra-400 hover:text-red-600 disabled:opacity-30"
                  disabled={opciones.length <= 2}
                  onClick={() =>
                    cambiar({
                      ...p,
                      opciones: opciones.filter((_, j) => j !== i),
                      correcta: p.correcta === i ? 0 : p.correcta > i ? p.correcta - 1 : p.correcta,
                    })
                  }
                  aria-label={`Quitar la opción ${letraDe(i)}`}
                >
                  ✕
                </button>
              </>
            )}
          </div>
        ))}
        {p.tipo === 'opciones' && opciones.length < 6 && (
          <button type="button" className="text-xs text-marca-700 hover:underline" onClick={() => cambiar({ ...p, opciones: [...opciones, ''] })}>
            + Opción
          </button>
        )}
      </div>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-verde-700">Si acierta</span>
          <textarea className={`${campo} min-h-14 bg-white`} value={p.acierto} onChange={(e) => cambiar({ ...p, acierto: e.target.value })} maxLength={600} />
        </label>
        <label className="block text-xs">
          <span className="mb-1 block font-medium text-[#a8550f]">Si se equivoca</span>
          <textarea className={`${campo} min-h-14 bg-white`} value={p.error} onChange={(e) => cambiar({ ...p, error: e.target.value })} maxLength={600} />
        </label>
      </div>
    </div>
  )
}

// ───────────────────────────────────────────────────────────────
// Participantes
// ───────────────────────────────────────────────────────────────

function Participantes({ triviaId, nombre }: { triviaId: string; nombre: string }) {
  const qc = useQueryClient()
  const [buscar, setBuscar] = useState('')
  const lista = useQuery({ queryKey: ['promos-participaciones', triviaId], queryFn: () => listarParticipaciones(triviaId), refetchInterval: 30_000 })

  const entregar = useMutation({
    mutationFn: ({ id, entregado }: { id: string; entregado: boolean }) => marcarEntregado(id, entregado),
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ['promos-participaciones', triviaId] })
      void qc.invalidateQueries({ queryKey: ['promos-trivias'] })
    },
  })

  const filtradas = useMemo(() => {
    const q = buscar.trim().toLowerCase()
    const datos = lista.data ?? []
    if (!q) return datos
    const digitos = normalizarWhatsapp(q)
    return datos.filter(
      (p) =>
        p.nombre.toLowerCase().includes(q) ||
        p.localidad.toLowerCase().includes(q) ||
        p.alimento.toLowerCase().includes(q) ||
        p.codigo.toLowerCase().includes(q) ||
        (digitos.length >= 3 && p.whatsapp.includes(digitos)),
    )
  }, [lista.data, buscar])

  const orden = useOrden('promos-participantes', filtradas, {
    fecha: (p) => p.creado_en,
    nombre: (p) => p.nombre,
    localidad: (p) => p.localidad,
    mascota: (p) => `${MASCOTAS[p.mascota]} ${EDADES[p.edad]}`,
    aciertos: (p) => p.aciertos,
    codigo: (p) => p.codigo,
    entregado: (p) => p.entregado_en ?? '',
  })
  const vista = usePaginaEnPantalla('promos-participantes', orden.filas, [buscar, orden.orden, triviaId])

  const total = lista.data?.length ?? 0
  const entregados = lista.data?.filter((p) => p.entregado_en).length ?? 0

  async function exportar() {
    await bajarListado(`Participantes ${slugDesde(nombre) || 'trivia'}.xlsx`, {
      columnas: [
        { titulo: 'Fecha', ancho: 17 },
        { titulo: 'Nombre', ancho: 24 },
        { titulo: 'Localidad', ancho: 16 },
        { titulo: 'WhatsApp', ancho: 15 },
        { titulo: 'Mascota', ancho: 10 },
        { titulo: 'Edad', ancho: 10 },
        { titulo: 'Alimento', ancho: 28 },
        { titulo: 'Acepta contacto', ancho: 9 },
        { titulo: 'Aciertos', tipo: 'numero', ancho: 9 },
        { titulo: 'Preguntas', tipo: 'numero', ancho: 9 },
        { titulo: 'Código', ancho: 13 },
        { titulo: 'Premio', ancho: 18 },
        { titulo: 'Entregado', ancho: 17 },
      ],
      filas: orden.filas.map((p) => [
        fechaCorta(p.creado_en),
        p.nombre,
        p.localidad,
        whatsappLegible(p.whatsapp),
        MASCOTAS[p.mascota],
        EDADES[p.edad],
        p.alimento,
        p.consentimiento ? 'Sí' : 'No',
        p.aciertos,
        p.preguntas,
        p.codigo,
        p.premio,
        p.entregado_en ? fechaCorta(p.entregado_en) : '',
      ]),
    })
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <input
          className={`${campo} sm:max-w-xs sm:flex-1`}
          value={buscar}
          onChange={(e) => setBuscar(e.target.value)}
          placeholder="Buscar nombre, localidad, código o WhatsApp"
          aria-label="Buscar participantes"
        />
        <span className="text-sm text-piedra-600">
          {total.toLocaleString('es-AR')} jugaron · {entregados.toLocaleString('es-AR')} retiraron
        </span>
        <button type="button" className={`${boton.secundario} sm:ml-auto`} onClick={() => void exportar()} disabled={!total}>
          Exportar a Excel
        </button>
      </div>

      {lista.error && <p className="text-sm text-red-700">No se pudo traer la lista: {enCastellano(lista.error)}</p>}
      {entregar.error && <p className="text-sm text-red-700">{enCastellano(entregar.error)}</p>}

      <div className={`${tarjeta} overflow-hidden`}>
        {lista.isLoading ? (
          <p className="px-4 py-6 text-sm text-piedra-600">Cargando…</p>
        ) : !total ? (
          <p className="px-4 py-8 text-center text-sm text-piedra-600">Todavía no jugó nadie. Cuando esté activa, compartí el enlace o el QR.</p>
        ) : (
          <>
            <table className="w-full table-fixed text-sm">
              <thead className="bg-piedra-50 text-left text-xs text-piedra-600">
                <tr>
                  <EncabezadoOrdenable columna="fecha" orden={orden} className="hidden w-32 px-3 py-2 font-medium xl:table-cell">
                    Fecha
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="nombre" orden={orden} className="px-3 py-2 font-medium">
                    Persona
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="mascota" orden={orden} className="hidden w-36 px-3 py-2 font-medium lg:table-cell">
                    Mascota
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="aciertos" orden={orden} derecha className="hidden w-24 px-3 py-2 text-right font-medium sm:table-cell">
                    Aciertos
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="codigo" orden={orden} className="hidden w-32 px-3 py-2 font-medium md:table-cell">
                    Código
                  </EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="entregado" orden={orden} className="w-32 px-3 py-2 font-medium">
                    Premio
                  </EncabezadoOrdenable>
                </tr>
              </thead>
              <tbody className="divide-y divide-borde">
                {vista.filas.map((p) => (
                  <FilaParticipante
                    key={p.id}
                    p={p}
                    ocupado={entregar.isPending && entregar.variables?.id === p.id}
                    alEntregar={(entregado) => entregar.mutate({ id: p.id, entregado })}
                  />
                ))}
              </tbody>
            </table>
            <Paginador pagina={vista.pagina} total={vista.total} className="border-t border-borde" />
          </>
        )}
      </div>
    </div>
  )
}

function FilaParticipante({ p, ocupado, alEntregar }: { p: Participacion; ocupado: boolean; alEntregar: (entregado: boolean) => void }) {
  return (
    <tr className="align-top">
      <td className="hidden px-3 py-2.5 text-piedra-600 xl:table-cell">{fechaCorta(p.creado_en)}</td>
      <td className="min-w-0 px-3 py-2.5">
        <span className="block truncate font-medium text-tinta">{p.nombre}</span>
        <span className="block truncate text-xs text-piedra-600">{p.localidad}</span>
        {p.consentimiento ? (
        <a
          href={enlaceWhatsapp(p.whatsapp)}
          target="_blank"
          rel="noreferrer"
          onClick={abrirEnlaceAfuera}
          className="inline-flex items-center gap-1 whitespace-nowrap text-xs text-verde-700 hover:underline"
        >
          <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
            <path d="M12 2a10 10 0 00-8.6 15.1L2 22l5-1.3A10 10 0 1012 2zm5.3 14.1c-.2.6-1.3 1.2-1.8 1.2-.5.1-1 .1-3.4-.9-2.8-1.2-4.6-4.1-4.8-4.3-.1-.2-1.1-1.5-1.1-2.9s.7-2.1 1-2.4c.3-.3.6-.3.8-.3h.6c.2 0 .4 0 .6.5l.9 2.1c.1.2.1.4 0 .5l-.4.6-.4.4c-.1.2-.3.3-.1.6.2.3.8 1.3 1.7 2.1 1.2 1 2.1 1.4 2.4 1.5.3.2.5.1.6 0l.9-1c.2-.3.4-.2.6-.1l2 1c.3.1.5.2.5.3.1.1.1.7-.1 1.3z" />
          </svg>
          {whatsappLegible(p.whatsapp)}
        </a>
        ) : (
          <span className="block text-xs text-piedra-600">
            {whatsappLegible(p.whatsapp)} · <span className="font-medium text-[#a8550f]">No quiere contacto</span>
          </span>
        )}
        <span className="block text-xs text-piedra-500 lg:hidden">
          {MASCOTAS[p.mascota]} · {EDADES[p.edad]}
          <span className="md:hidden"> · {p.codigo}</span>
        </span>
        {p.alimento && <span className="block break-words text-xs text-piedra-500 lg:hidden">Come: {p.alimento}</span>}
        <span className="block text-xs text-piedra-500 xl:hidden">{fechaCorta(p.creado_en)}</span>
      </td>
      <td className="hidden px-3 py-2.5 lg:table-cell">
        {MASCOTAS[p.mascota]} · {EDADES[p.edad]}
        {p.alimento && <span className="block max-w-56 break-words text-xs text-piedra-500">{p.alimento}</span>}
      </td>
      <td className="hidden px-3 py-2.5 text-right tabular-nums sm:table-cell">
        {p.aciertos} de {p.preguntas}
      </td>
      <td className="hidden px-3 py-2.5 font-mono text-xs md:table-cell">{p.codigo}</td>
      <td className="px-3 py-2.5">
        {p.entregado_en ? (
          <div>
            <span className="block text-xs font-medium text-verde-700">Entregado</span>
            <button type="button" className="text-xs text-piedra-500 hover:underline" disabled={ocupado} onClick={() => alEntregar(false)}>
              Deshacer
            </button>
          </div>
        ) : (
          <button type="button" className={botonChico.principal} disabled={ocupado} onClick={() => alEntregar(true)}>
            {ocupado ? '…' : 'Marcar entregado'}
          </button>
        )}
      </td>
    </tr>
  )
}

// ───────────────────────────────────────────────────────────────
// Vista previa y QR
// ───────────────────────────────────────────────────────────────

function VentanaCompleta({
  titulo,
  alCerrar,
  acciones,
  children,
}: {
  titulo: string
  alCerrar: () => void
  acciones?: React.ReactNode
  children: React.ReactNode
}) {
  useEffect(() => {
    const tecla = (e: KeyboardEvent) => e.key === 'Escape' && alCerrar()
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [alCerrar])
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-tinta/40 backdrop-blur-[2px]" role="dialog" aria-modal="true" aria-label={titulo}>
      <div className="flex items-center justify-between gap-2 bg-white px-4 py-2 shadow">
        <span className="text-sm font-semibold text-tinta">{titulo}</span>
        <span className="flex gap-2">
          {acciones}
          <button type="button" className={botonChico.secundario} onClick={alCerrar}>
            Cerrar
          </button>
        </span>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
    </div>
  )
}

function VistaPrevia({ datos, alCerrar }: { datos: DatosTrivia; alCerrar: () => void }) {
  const [vuelta, setVuelta] = useState(0)
  const conexion = useMemo(() => conexionDePrueba(datos.premio), [datos.premio])
  const trivia = { ...datos, preguntas: datos.preguntas.filter((p) => !faltaEnPregunta(p)) }
  const incompletas = datos.preguntas.length - trivia.preguntas.length
  return (
    <VentanaCompleta
      titulo={incompletas ? `Vista previa · ${incompletas === 1 ? '1 pregunta incompleta no se muestra' : `${incompletas} preguntas incompletas no se muestran`}` : 'Vista previa · no se guarda nada'}
      alCerrar={alCerrar}
      acciones={
        <button type="button" className={botonChico.suave} onClick={() => setVuelta((n) => n + 1)}>
          Empezar de nuevo
        </button>
      }
    >
      <div className="mx-auto h-full max-w-md">
        <JuegoTrivia key={vuelta} trivia={trivia} conexion={conexion} />
      </div>
    </VentanaCompleta>
  )
}

function VentanaQr({ slug, nombre, activa, alCerrar }: { slug: string; nombre: string; activa: boolean; alCerrar: () => void }) {
  const [imagen, setImagen] = useState<string | null>(null)
  const enlace = enlacePublico(slug)
  useEffect(() => {
    QRCode.toDataURL(enlace, { errorCorrectionLevel: 'M', margin: 2, width: 800, color: { dark: '#3d0134', light: '#ffffff' } })
      .then(setImagen)
      .catch(() => setImagen(null))
  }, [enlace])
  return (
    <VentanaCompleta titulo="Código QR para el stand" alCerrar={alCerrar}>
      <div className="mx-auto flex max-w-sm flex-col items-center gap-3 p-6">
        {!activa && (
          <p className="w-full rounded-xl bg-white px-4 py-3 text-sm font-medium text-[#a8550f] shadow">
            La trivia no está activa: este QR no va a funcionar hasta que la actives.
          </p>
        )}
        <div className="w-full rounded-2xl bg-white p-4 text-center shadow">
          {imagen ? <img src={imagen} alt={`QR de ${enlace}`} className="mx-auto w-full max-w-[280px]" /> : <p className="py-20 text-sm">Armando el QR…</p>}
          <p className="mt-2 break-all text-xs text-piedra-600">{enlace}</p>
        </div>
        {imagen && (
          <a href={imagen} download={`QR ${slugDesde(nombre) || slug}.png`} className={boton.principal}>
            Descargar imagen
          </a>
        )}
      </div>
    </VentanaCompleta>
  )
}
