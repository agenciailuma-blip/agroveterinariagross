import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import { limpiarCbu } from '@/lib/cbu'

/*
  ─────────────────────────────────────────────────────────────
  Proveedores

  Puntos 5 y 4 de Lucas. El proveedor es mínimo a propósito —nombre,
  CUIT, contacto— porque lo que lo justifica hoy no es llevarle una
  cuenta: es poder **aumentar precios de una**.

  Cuando un laboratorio aumenta, hoy hay que corregir producto por
  producto sobre 2.261. Con esto se elige el proveedor, se pone +7% y
  listo.

  **No se replica en la base local.** El mostrador no necesita saber a
  quién se le compra: los proveedores se miran y se tocan desde la
  oficina, con conexión. Replicarlos sería sumar peso a cada terminal
  para un dato que nunca se lee ahí.
  ─────────────────────────────────────────────────────────────
*/

export interface Proveedor {
  id: string
  codigo: string | null
  nombre: string
  nombre_fantasia: string | null
  condicion_iva_id: number | null
  tipo_documento_id: number | null
  numero_documento: string | null
  domicilio: string | null
  localidad: string | null
  provincia: string | null
  telefono: string | null
  email: string | null
  contacto: string | null
  observaciones: string | null
  /** CBU o CVU para transferirle: los 22 dígitos, sin separadores. */
  cbu: string | null
  /** Alias de la cuenta, como lo da el banco. */
  alias: string | null
  /*
    El mínimo que acepta para un pedido, y en qué lo cuenta: unos piden
    un monto, otros bultos y otros kilos. Vacío: no pide mínimo.
  */
  minimo_tipo: TipoMinimo | null
  minimo_valor: number | null
  activo: boolean
}

export type TipoMinimo = 'monto' | 'bultos' | 'kilos'

export const PROVEEDOR_NUEVO: Omit<Proveedor, 'id'> = {
  codigo: null,
  nombre: '',
  nombre_fantasia: null,
  // 80 es CUIT y 1 es Responsable Inscripto en las tablas de ARCA. Un
  // proveedor de una agroveterinaria es casi siempre las dos cosas;
  // arrancar ahí ahorra dos clics en el caso normal.
  condicion_iva_id: 1,
  tipo_documento_id: 80,
  numero_documento: null,
  domicilio: null,
  localidad: null,
  provincia: null,
  telefono: null,
  email: null,
  contacto: null,
  observaciones: null,
  cbu: null,
  alias: null,
  minimo_tipo: null,
  minimo_valor: null,
  activo: true,
}

const CAMPOS =
  'id, codigo, nombre, nombre_fantasia, condicion_iva_id, tipo_documento_id, numero_documento, domicilio, localidad, provincia, telefono, email, contacto, observaciones, cbu, alias, minimo_tipo, minimo_valor, activo'

// Todos (de a mil): la pantalla ordena y muestra de a 50. Antes cortaba en 300.
export async function listarProveedores(texto = ''): Promise<Proveedor[]> {
  const data = await todasLasFilas<Proveedor>((desde, hasta) => {
    let q = supabase
      .from('proveedor')
      .select(CAMPOS)
      .is('eliminado_en', null)
      .order('nombre')
      .order('id')
      .range(desde, hasta)
    if (texto.trim()) {
      const patron = `%${texto.replace(/[%_]/g, '')}%`
      q = q.or(`nombre.ilike.${patron},nombre_fantasia.ilike.${patron},numero_documento.ilike.${patron}`)
    }
    return q
  })
  // El mínimo llega como texto (numeric de la base).
  return data.map((p) => ({
    ...p,
    minimo_valor: p.minimo_valor == null ? null : Number(p.minimo_valor),
  }))
}

/** Cuántos productos tiene asignados cada proveedor. */
export async function productosPorProveedor(): Promise<Map<string, number>> {
  // De a mil: con una sola consulta el servidor cortaba en mil productos
  // y la cuenta salía corta.
  let data: { proveedor_id: string }[]
  try {
    data = await todasLasFilas<{ proveedor_id: string }>((desde, hasta) =>
      supabase
        .from('producto')
        .select('proveedor_id')
        .not('proveedor_id', 'is', null)
        .is('eliminado_en', null)
        .order('id')
        .range(desde, hasta),
    )
  } catch {
    return new Map()
  }

  const cuenta = new Map<string, number>()
  for (const f of data) {
    const id = f.proveedor_id as string
    cuenta.set(id, (cuenta.get(id) ?? 0) + 1)
  }
  return cuenta
}

export async function guardarProveedor(
  datos: Partial<Proveedor>,
  id?: string,
): Promise<string> {
  const campos = {
    ...datos,
    nombre: datos.nombre?.trim(),
    // Un CUIT vacío tiene que ser null y no cadena vacía: el índice
    // único ignora los nulos, pero dos cadenas vacías chocan entre sí
    // y el segundo proveedor sin CUIT no se podría cargar.
    numero_documento: datos.numero_documento?.trim() || null,
    codigo: datos.codigo?.trim() || null,
    // El CBU se pega de un mail con espacios o guiones: se guardan sólo
    // los dígitos, que es lo que controla la base.
    ...('cbu' in datos ? { cbu: limpiarCbu(datos.cbu ?? '') || null } : {}),
    ...('alias' in datos ? { alias: datos.alias?.trim() || null } : {}),
  }

  if (id) {
    const { error } = await supabase.from('proveedor').update(campos).eq('id', id)
    if (error) throw new Error(traducir(error.message))
    return id
  }

  const { data, error } = await supabase
    .from('proveedor')
    .insert(campos)
    .select('id')
    .single<{ id: string }>()
  if (error) throw new Error(traducir(error.message))
  return data.id
}

/** Baja lógica, como todo lo demás: el histórico de productos no se toca. */
export async function darDeBajaProveedor(id: string): Promise<void> {
  const { error } = await supabase
    .from('proveedor')
    .update({ eliminado_en: new Date().toISOString(), activo: false })
    .eq('id', id)
  if (error) throw new Error(error.message)
}

function traducir(mensaje: string): string {
  if (mensaje.includes('proveedor_documento_unico')) {
    return 'Ya hay un proveedor cargado con ese CUIT.'
  }
  if (mensaje.includes('proveedor_cbu_valido')) {
    return 'El CBU o CVU no es válido: los dígitos verificadores no cierran. Fijate que no haya un número cambiado.'
  }
  if (mensaje.includes('proveedor_minimo_completo') || mensaje.includes('proveedor_minimo_valor_check')) {
    return 'El pedido mínimo necesita las dos cosas: en qué lo cuenta y cuánto, mayor que cero.'
  }
  if (mensaje.includes('proveedor_alias_valido')) {
    return 'El alias no es válido: tiene entre 6 y 20 caracteres, sólo letras, números, puntos y guiones.'
  }
  return mensaje
}

/*
  ─────────────────────────────────────────────────────────────
  El aumento masivo — punto 4

  Lo delicado no es aplicarlo: es **poder deshacerlo**. Un +70%
  tipeado donde iba +7% arruina el mostrador entero y se descubre con
  el primer cliente. Por eso la base guarda el precio anterior de cada
  producto y existe `revertirAumento`.
  ─────────────────────────────────────────────────────────────
*/

export type AlcanceAumento = 'precio' | 'costo' | 'ambos'

/** Cuántos productos tocaría, antes de tocarlos. */
export async function contarParaAumento(
  proveedorId: string | null,
  categoriaId: string | null,
): Promise<number> {
  const { data, error } = await supabase.rpc('contar_productos_para_aumento', {
    p_proveedor_id: proveedorId,
    p_categoria_id: categoriaId,
  })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export async function aumentarPrecios(opciones: {
  porcentaje: number
  proveedorId?: string | null
  categoriaId?: string | null
  alcance?: AlcanceAumento
  motivo?: string | null
}): Promise<string> {
  const { data, error } = await supabase.rpc('aumentar_precios', {
    p_porcentaje: opciones.porcentaje,
    p_proveedor_id: opciones.proveedorId ?? null,
    p_categoria_id: opciones.categoriaId ?? null,
    p_alcance: opciones.alcance ?? 'precio',
    p_motivo: opciones.motivo ?? null,
  })
  if (error) throw new Error(error.message)
  return data as string
}

export async function revertirAumento(id: string): Promise<number> {
  const { data, error } = await supabase.rpc('revertir_aumento', { p_aumento_id: id })
  if (error) throw new Error(error.message)
  return Number(data ?? 0)
}

export interface AumentoAplicado {
  id: string
  porcentaje: number
  alcance: AlcanceAumento
  productos: number
  motivo: string | null
  aplicado_en: string
  revertido_en: string | null
  proveedor: { nombre: string } | null
  categoria: { nombre: string } | null
  aplicado_por: { nombre: string } | null
}

export async function listarAumentos(): Promise<AumentoAplicado[]> {
  const { data, error } = await supabase
    .from('aumento_precio')
    .select(
      `id, porcentaje, alcance, productos, motivo, aplicado_en, revertido_en,
       proveedor:proveedor_id(nombre), categoria:categoria_id(nombre),
       aplicado_por:aplicado_por(nombre)`,
    )
    .order('aplicado_en', { ascending: false })
    .limit(30)
  if (error) throw new Error(error.message)

  // PostgREST devuelve las relaciones como objeto o arreglo según cómo
  // infiera la cardinalidad. Se normaliza acá, igual que en el resto.
  const uno = <T,>(v: T | T[] | null): T | null => (Array.isArray(v) ? (v[0] ?? null) : v)
  return ((data ?? []) as unknown as AumentoAplicado[]).map((a) => ({
    ...a,
    porcentaje: Number(a.porcentaje),
    proveedor: uno(a.proveedor),
    categoria: uno(a.categoria),
    aplicado_por: uno(a.aplicado_por),
  }))
}

/** Adónde transferirle a un proveedor. Lo usa el pago, para copiarlo. */
export async function datosParaTransferir(
  proveedorId: string,
): Promise<{ cbu: string | null; alias: string | null; numero_documento: string | null }> {
  const { data, error } = await supabase
    .from('proveedor')
    .select('cbu, alias, numero_documento')
    .eq('id', proveedorId)
    .single()
  if (error) throw new Error(error.message)
  return data as { cbu: string | null; alias: string | null; numero_documento: string | null }
}
