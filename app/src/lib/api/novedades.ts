import { supabase } from '@/lib/supabase'

/*
  Los mails de novedades (30/11): «se te está por terminar» y «¿cómo te
  fue?». Los arma y los manda el servidor (20261130150000_mails_de_novedades.sql
  y la función mails-novedades); desde la app sólo se configuran.
*/

export const CLAVES_NOVEDADES = {
  activo: 'novedades.activo',
  enlaceResena: 'novedades.enlace_resena',
  enlaceTienda: 'novedades.enlace_tienda',
  cuponBienvenida: 'novedades.cupon_bienvenida',
} as const

/* Un cupón como lo crea la tienda: letras, números, guion y guion bajo. Vacío también vale. */
export function cuponValido(texto: string): boolean {
  const t = texto.trim()
  return t === '' || /^[A-Za-z0-9_-]{1,40}$/.test(t)
}

export interface CategoriaConDias {
  id: string
  nombre: string
  dias_reposicion: number | null
}

export async function listarCategoriasConDias(): Promise<CategoriaConDias[]> {
  const { data, error } = await supabase
    .from('categoria')
    .select('id, nombre, dias_reposicion')
    .is('eliminado_en', null)
    .order('orden')
  if (error) throw new Error(error.message)
  return (data ?? []) as CategoriaConDias[]
}

export async function guardarDiasDeCategoria(id: string, dias: number | null) {
  const { error } = await supabase.from('categoria').update({ dias_reposicion: dias }).eq('id', id)
  if (error) {
    if (error.message.includes('categoria_dias_reposicion_validos'))
      throw new Error('Los días van de 1 a 730. Para no mandar recordatorio, dejalo vacío.')
    throw new Error(error.message)
  }
}

/* Un enlace que sirve para el botón del mail: tiene que ser https. Vacío también vale. */
export function enlaceValido(url: string): boolean {
  const u = url.trim()
  return u === '' || /^https:\/\/[^\s"'<>]+\.[^\s"'<>]+$/i.test(u)
}

/* Días de reposición escritos en la pantalla: vacío es «sin recordatorio». */
export function diasDesdeTexto(texto: string): number | null | 'invalido' {
  const t = texto.trim()
  if (t === '') return null
  const n = Number(t)
  return Number.isInteger(n) && n >= 1 && n <= 730 ? n : 'invalido'
}

export interface ResumenNovedades {
  enviados30: number
  bajas: number
}

export async function resumenNovedades(): Promise<ResumenNovedades> {
  const desde = new Date(Date.now() - 30 * 86400000).toISOString()
  const [enviados, bajas] = await Promise.all([
    supabase.from('mail_novedad').select('id', { count: 'exact', head: true }).eq('estado', 'enviado').gte('enviado_en', desde),
    supabase.from('contacto_mail').select('email', { count: 'exact', head: true }).eq('acepta_novedades', false),
  ])
  if (enviados.error) throw new Error(enviados.error.message)
  if (bajas.error) throw new Error(bajas.error.message)
  return { enviados30: enviados.count ?? 0, bajas: bajas.count ?? 0 }
}

/*
  Los datos para transferir (01/12): van en el mail de «recibimos tu
  pedido» cuando se paga con transferencia, y la tienda los lee de
  GET /transferencia para mostrarlos en el checkout. Sin CBU, por ahora.
*/
export const CLAVES_TRANSFERENCIA = {
  titular: 'transferencia.titular',
  cuit: 'transferencia.cuit',
  alias: 'transferencia.alias',
} as const

/* CUIT de 11 dígitos, con o sin guiones. Vacío también vale. */
export function cuitValido(texto: string): boolean {
  const t = texto.trim()
  return t === '' || /^\d{2}-?\d{8}-?\d$/.test(t)
}

/* Alias bancario: de 6 a 20 letras, números, puntos o guiones. Vacío también vale. */
export function aliasValido(texto: string): boolean {
  const t = texto.trim()
  return t === '' || /^[A-Za-z0-9.-]{6,20}$/.test(t)
}
