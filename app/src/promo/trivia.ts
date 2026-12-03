/*
  ─────────────────────────────────────────────────────────────
  La trivia de Promos: lo que no depende de la pantalla

  Lo usan las dos puntas: la página pública donde juega la gente
  (`promo.html`) y la pantalla del sistema donde se arma (Promos ›
  Trivias). Por eso no importa nada del sistema: la página pública tiene
  que ser liviana y no cargar el resto de la aplicación.

  Spec: docs/specs/2026-12-03 Promos - Trivia con cartas.md
  ─────────────────────────────────────────────────────────────
*/

export type TipoPregunta = 'si_no' | 'opciones'
export type FinalTrivia = 'cartas' | 'raspadita'
export type EstadoTrivia = 'borrador' | 'activa' | 'cerrada'
export type Mascota = 'perro' | 'gato' | 'otro'
export type EdadMascota = 'cachorro' | 'adulto' | 'senior'

export interface Pregunta {
  tipo: TipoPregunta
  texto: string
  /** Sólo en las de varias opciones (de 2 a 6). */
  opciones?: string[]
  /** El índice de la correcta. En sí o no, 0 = Sí y 1 = No. */
  correcta: number
  /** Lo que se le explica al que acierta. */
  acierto: string
  /** Lo que se le explica al que se equivoca. */
  error: string
}

/** Lo que llega al enlace público. */
export interface TriviaPublica {
  slug: string
  estado: EstadoTrivia
  titulo: string
  texto: string
  final: FinalTrivia
  premio: string
  retiro: string
  imagen_cara: string | null
  preguntas: Pregunta[]
}

export interface DatosParticipante {
  nombre: string
  localidad: string
  whatsapp: string
  mascota: Mascota | ''
  edad: EdadMascota | ''
  /** Qué come hoy la mascota, como lo escriba la persona. */
  alimento: string
  /** Si acepta que Gross la contacte. Optativo: sin tildar, juega igual. */
  consentimiento: boolean
}

export interface Resultado {
  codigo: string
  premio: string
  ya_participaste: boolean
}

export const MASCOTAS: Record<Mascota, string> = { perro: 'Perro', gato: 'Gato', otro: 'Otro' }
export const EDADES: Record<EdadMascota, string> = { cachorro: 'Cachorro', adulto: 'Adulto', senior: 'Senior' }
export const ESTADOS: Record<EstadoTrivia, string> = { borrador: 'Borrador', activa: 'Activa', cerrada: 'Cerrada' }

/** Dónde se juega. La misma web del sistema, en una dirección que no pide sesión. */
export const WEB_PUBLICA = 'https://empresa.agroveterinariagross.com.ar'

export function enlacePublico(slug: string): string {
  return `${WEB_PUBLICA}/promo/${slug}`
}

/** Las opciones que se muestran, sea cual sea el tipo. */
export function opcionesDe(p: Pregunta): string[] {
  return p.tipo === 'si_no' ? ['Sí', 'No'] : (p.opciones ?? [])
}

/** «a)», «b)», «c)»… delante de cada opción redactada. */
export function letraDe(i: number): string {
  return String.fromCharCode(97 + i)
}

/*
  El WhatsApp como lo compara la base (app.promo_whatsapp): sólo dígitos,
  sin el 54 del país, el 9 de celular ni el 0 de larga distancia. Tienen
  que dar lo mismo las dos puntas: con eso se sabe si alguien ya jugó.
*/
export function normalizarWhatsapp(texto: string): string {
  return texto.replace(/\D/g, '').replace(/^54/, '').replace(/^9/, '').replace(/^0/, '')
}

/** Para abrir el chat: con diez dígitos (característica + número) se le pone el 549. */
export function enlaceWhatsapp(guardado: string): string {
  const n = normalizarWhatsapp(guardado)
  return `https://wa.me/${n.length === 10 ? `549${n}` : n}`
}

/** «3755 12-3456» para leer en una tabla. */
export function whatsappLegible(guardado: string): string {
  const n = normalizarWhatsapp(guardado)
  if (n.length !== 10) return n
  return `${n.slice(0, 4)} ${n.slice(4, 6)}-${n.slice(6)}`
}

/** Qué le falta a cada pantalla de datos (null: se puede seguir). */
export function faltaEnDatos(d: DatosParticipante): string | null {
  if (!d.nombre.trim()) return 'Escribí tu nombre.'
  if (!d.localidad.trim()) return 'Escribí tu localidad.'
  const wa = normalizarWhatsapp(d.whatsapp)
  // Un número de otro país se escribe con + adelante (Paraguay, Brasil): ahí no se exige el largo argentino.
  const deAfuera = d.whatsapp.trim().startsWith('+') && !d.whatsapp.replace(/\D/g, '').startsWith('54')
  if (deAfuera ? wa.length < 8 || wa.length > 15 : wa.length !== 10) {
    return wa.length > 10 && !deAfuera
      ? 'Parece que sobra algo: escribí la característica y el número, sin el 0 ni el 15.'
      : 'Revisá el WhatsApp: característica y número, sin el 0 ni el 15 (10 números).'
  }
  return null
}

/** El alimento: una línea, no puede ir vacía. */
export function faltaEnAlimento(texto: string): string | null {
  return texto.trim() ? null : 'Contanos qué come, aunque sea la marca.'
}

export function esCorrecta(p: Pregunta, respuesta: number): boolean {
  return respuesta === p.correcta
}

export function contarAciertos(preguntas: Pregunta[], respuestas: number[]): number {
  return preguntas.reduce((n, p, i) => n + (respuestas[i] !== undefined && esCorrecta(p, respuestas[i]) ? 1 : 0), 0)
}

/** «evento de diciembre» → «evento-de-diciembre», para la dirección pública. */
export function slugDesde(texto: string): string {
  return texto
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60)
    .replace(/-+$/g, '')
}

export function slugValido(slug: string): boolean {
  return slug.length >= 3 && slug.length <= 60 && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)
}

export function preguntaVacia(tipo: TipoPregunta = 'si_no'): Pregunta {
  return tipo === 'si_no'
    ? { tipo, texto: '', correcta: 0, acierto: '', error: '' }
    : { tipo, texto: '', opciones: ['', '', ''], correcta: 0, acierto: '', error: '' }
}

/** Qué le falta a una pregunta para guardarse (lo mismo que revisa la base). */
export function faltaEnPregunta(p: Pregunta): string | null {
  if (!p.texto.trim()) return 'falta el texto'
  const opciones = opcionesDe(p)
  if (p.tipo === 'opciones') {
    if (opciones.length < 2 || opciones.length > 6) return 'necesita entre 2 y 6 opciones'
    if (opciones.some((o) => !o.trim())) return 'hay una opción vacía'
  }
  if (!Number.isInteger(p.correcta) || p.correcta < 0 || p.correcta >= opciones.length) return 'falta marcar la correcta'
  return null
}

/** Las opciones de una pregunta al cambiarle el tipo, sin perder lo escrito. */
export function cambiarTipo(p: Pregunta, tipo: TipoPregunta): Pregunta {
  if (p.tipo === tipo) return p
  if (tipo === 'si_no') {
    const { opciones: _sacar, ...resto } = p
    void _sacar
    return { ...resto, tipo, correcta: p.correcta > 1 ? 0 : p.correcta }
  }
  return { ...p, tipo, opciones: ['', '', ''], correcta: 0 }
}

/** Para mostrar la cara de la carta: si no subieron una, la de la marca. */
export function caraDe(t: Pick<TriviaPublica, 'imagen_cara'>): string | null {
  return t.imagen_cara && /^https:\/\//.test(t.imagen_cara) ? t.imagen_cara : null
}

/*
  Cuánto espera cada paso del giro: arranca rápido y frena de a poco,
  como una ruleta. Unos 3 segundos en total.
*/
export function pausasDelGiro(pasos = 18): number[] {
  return Array.from({ length: pasos }, (_, i) => {
    const t = i / (pasos - 1)
    return Math.round(60 + 420 * t * t * t)
  })
}

/** Qué parte del lienzo ya se raspó (0 a 1), mirando uno de cada `paso` píxeles. */
export function proporcionRaspada(datos: Uint8ClampedArray, paso = 16): number {
  let total = 0
  let raspados = 0
  for (let i = 3; i < datos.length; i += 4 * paso) {
    total++
    if (datos[i] < 40) raspados++
  }
  return total ? raspados / total : 0
}
