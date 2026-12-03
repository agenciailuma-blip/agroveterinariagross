import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import type { EdadMascota, EstadoTrivia, FinalTrivia, Mascota, Pregunta } from '@/promo/trivia'

/*
  ─────────────────────────────────────────────────────────────
  Promos › Trivias, desde el sistema

  Armar una trivia, ver quién participó y marcar los premios entregados.
  Lo que ve el participante vive en `src/promo/` (la página pública).
  Las reglas están en la base:
  supabase/migrations/20261203180000_promos_trivia.sql

  Necesita conexión: no es algo del mostrador.
  ─────────────────────────────────────────────────────────────
*/

const DEPOSITO = 'promos'
/* La cara de la carta: proporción 2 × 3, lo que entra en la carta. */
export const CARA_ANCHO = 600
export const CARA_ALTO = 900

export interface Trivia {
  id: string
  slug: string
  nombre: string
  estado: EstadoTrivia
  titulo: string
  texto: string
  final: FinalTrivia
  premio: string
  retiro: string
  imagen_cara: string | null
  preguntas: Pregunta[]
  creado_en: string
  actualizado_en: string
}

export type DatosTrivia = Omit<Trivia, 'id' | 'creado_en' | 'actualizado_en'>

export interface Participacion {
  id: string
  trivia_id: string
  nombre: string
  localidad: string
  whatsapp: string
  mascota: Mascota
  edad: EdadMascota
  alimento: string
  /** false: no quiere que lo contacten. */
  consentimiento: boolean
  aciertos: number
  preguntas: number
  codigo: string
  premio: string
  creado_en: string
  entregado_en: string | null
}

export interface TriviaConCuentas extends Trivia {
  participantes: number
  entregados: number
}

export function triviaVacia(): DatosTrivia {
  return {
    slug: '',
    nombre: '',
    estado: 'borrador',
    titulo: '¡Jugá y ganá!',
    texto: 'Respondé unas preguntas sobre tu mascota y llevate un regalo.',
    final: 'cartas',
    premio: 'Muestra gratis',
    retiro: 'Mostrá esta pantalla en el stand de Gross.',
    imagen_cara: null,
    preguntas: [],
  }
}

export async function listarTrivias(): Promise<TriviaConCuentas[]> {
  const [trivias, cuentas] = await Promise.all([
    supabase.from('promo_trivia').select('*').order('creado_en', { ascending: false }),
    todasLasFilas<{ trivia_id: string; entregado_en: string | null }>((d, h) =>
      supabase.from('promo_participacion').select('trivia_id, entregado_en').order('id').range(d, h),
    ),
  ])
  if (trivias.error) throw new Error(trivias.error.message)
  const porTrivia = new Map<string, { participantes: number; entregados: number }>()
  for (const c of cuentas) {
    const t = porTrivia.get(c.trivia_id) ?? { participantes: 0, entregados: 0 }
    t.participantes++
    if (c.entregado_en) t.entregados++
    porTrivia.set(c.trivia_id, t)
  }
  return ((trivias.data ?? []) as Trivia[]).map((t) => ({ ...t, ...(porTrivia.get(t.id) ?? { participantes: 0, entregados: 0 }) }))
}

export async function guardarTrivia(id: string, datos: DatosTrivia): Promise<Trivia> {
  const { data, error } = await supabase.rpc('guardar_promo_trivia', { p_id: id, p: datos })
  if (error) throw new Error(error.message)
  return data as Trivia
}

export async function listarParticipaciones(triviaId: string): Promise<Participacion[]> {
  return todasLasFilas<Participacion>((d, h) =>
    supabase
      .from('promo_participacion')
      .select('id, trivia_id, nombre, localidad, whatsapp, mascota, edad, alimento, consentimiento, aciertos, preguntas, codigo, premio, creado_en, entregado_en')
      .eq('trivia_id', triviaId)
      .order('creado_en', { ascending: false })
      .order('id')
      .range(d, h),
  )
}

export async function marcarEntregado(id: string, entregado: boolean): Promise<void> {
  const { error } = await supabase.rpc('promo_premio_entregado', { p_id: id, p_entregado: entregado })
  if (error) throw new Error(error.message)
}

/** Cómo recortar una imagen para que llene la carta sin deformarse (como `object-fit: cover`). */
export function recorteParaCarta(ancho: number, alto: number, destinoAncho = CARA_ANCHO, destinoAlto = CARA_ALTO) {
  const escala = Math.max(destinoAncho / ancho, destinoAlto / alto)
  const w = destinoAncho / escala
  const h = destinoAlto / escala
  return { x: (ancho - w) / 2, y: (alto - h) / 2, ancho: w, alto: h }
}

/*
  La cara de la carta: se recorta al centro en proporción de carta, se
  achica a 600 × 900 y se sube en JPG. Devuelve la dirección pública.
*/
export async function subirCara(triviaId: string, archivo: Blob): Promise<string> {
  let imagen: ImageBitmap
  try {
    imagen = await createImageBitmap(archivo)
  } catch {
    throw new Error('No se pudo leer la imagen. Probá con un JPG o PNG.')
  }
  const r = recorteParaCarta(imagen.width, imagen.height)
  const lienzo = document.createElement('canvas')
  lienzo.width = CARA_ANCHO
  lienzo.height = CARA_ALTO
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('Esta computadora no pudo preparar la imagen.')
  ctx.fillStyle = '#ffffff'
  ctx.fillRect(0, 0, CARA_ANCHO, CARA_ALTO)
  ctx.drawImage(imagen, r.x, r.y, r.ancho, r.alto, 0, 0, CARA_ANCHO, CARA_ALTO)
  imagen.close()
  const blob = await new Promise<Blob | null>((listo) => lienzo.toBlob(listo, 'image/jpeg', 0.86))
  if (!blob) throw new Error('Esta computadora no pudo preparar la imagen.')

  const ruta = `${triviaId}/cara-${crypto.randomUUID()}.jpg`
  const { error } = await supabase.storage.from(DEPOSITO).upload(ruta, blob, {
    contentType: 'image/jpeg',
    cacheControl: '31536000',
    upsert: false,
  })
  if (error) throw new Error(`No se pudo subir la imagen: ${error.message}`)
  return supabase.storage.from(DEPOSITO).getPublicUrl(ruta).data.publicUrl
}
