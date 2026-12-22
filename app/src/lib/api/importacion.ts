import { supabase } from '@/lib/supabase'
import { todasLasFilas } from '@/lib/api/todasLasFilas'
import { aPayloadImportacion } from '@/lib/importacion/planilla'
import type { Campo } from '@/lib/importacion/planilla'

export interface ResultadoFila {
  fila: number
  codigo: string | null
  resultado: 'creado' | 'actualizado' | 'error'
  detalle: string | null
}

export interface ResumenImportacion {
  creados: number
  actualizados: number
  errores: ResultadoFila[]
  avisos: ResultadoFila[]
}

/*
  Se manda de a 200 filas.

  Un archivo de 3.000 productos en una sola llamada tarda lo suficiente
  como para que el navegador o el servidor corten por tiempo, y ahí no se
  sabe qué entró y qué no. De a tandas, cada una es una transacción que
  cerró o falló, y la pantalla puede mostrar el avance mientras tanto —
  que en una carga de varios minutos es la diferencia entre esperar y
  pensar que se colgó.
*/
const TANDA = 200

/*
  El número de fila que ve la persona en su Excel.

  La base devuelve la posición de la fila entre las que se mandaron, y
  eso no es la fila del archivo: arriba puede haber un título y el
  encabezado, y en el medio filas vacías o con error que no viajaron.
  Decir «fila 3» cuando en el Excel es la 5 manda a corregir la fila
  equivocada. Se vio el 28/09 probando la importación de clientes; la de
  productos tenía lo mismo.

  Y se listan en el orden del archivo: los productos no viajan en ese
  orden —las cajas van antes que sus sueltas—, y una lista que salta de
  la fila 40 a la 12 se lee peor al lado del Excel.
*/
export function aFilasDelArchivo(resumen: ResumenImportacion, lineas: number[]): ResumenImportacion {
  const traducir = (filas: ResultadoFila[]) =>
    filas.map((f) => ({ ...f, fila: lineas[f.fila - 1] ?? f.fila })).sort((a, b) => a.fila - b.fila)
  return { ...resumen, errores: traducir(resumen.errores), avisos: traducir(resumen.avisos) }
}

export async function importarProductos(
  filas: Partial<Record<Campo, string>>[],
  crearReferencias: boolean,
  onAvance?: (procesadas: number, total: number) => void,
): Promise<ResumenImportacion> {
  const resumen: ResumenImportacion = { creados: 0, actualizados: 0, errores: [], avisos: [] }

  for (let i = 0; i < filas.length; i += TANDA) {
    const tanda = filas.slice(i, i + TANDA).map(aPayloadImportacion)

    const { data, error } = await supabase.rpc('importar_productos', {
      p_filas: tanda,
      p_crear_referencias: crearReferencias,
    })

    if (error) throw new Error(`No se pudo importar desde la fila ${i + 1}: ${error.message}`)

    for (const cruda of (data ?? []) as ResultadoFila[]) {
      // La función numera dentro de su tanda; acá se pasa a la posición
      // entre todas las filas que se mandaron. El número de fila del
      // Excel lo pone aFilasDelArchivo(), en la pantalla.
      const fila = { ...cruda, fila: cruda.fila + i }

      if (fila.resultado === 'error') resumen.errores.push(fila)
      else {
        if (fila.resultado === 'creado') resumen.creados++
        else resumen.actualizados++
        // Entró, pero con algo que conviene mirar (un código de barra
        // que ya era de otro producto, por ejemplo).
        if (fila.detalle) resumen.avisos.push(fila)
      }
    }

    onAvance?.(Math.min(i + TANDA, filas.length), filas.length)
  }

  return resumen
}

/*
  ─────────────────────────────────────────────────────────────
  Clientes con su saldo, y saldos de proveedores

  Las dos planillas del día del corte. Van de a tandas por la misma razón
  que los productos, y cada fila vuelve con su resultado: creada,
  actualizada, con un aviso para mirar, o rechazada y por qué.
  ─────────────────────────────────────────────────────────────
*/

async function importarEnTandas(
  funcion: 'importar_clientes' | 'importar_saldos_proveedores' | 'importar_proveedores',
  parametros: (tanda: Record<string, string>[]) => Record<string, unknown>,
  filas: Record<string, string>[],
  onAvance?: (procesadas: number, total: number) => void,
): Promise<ResumenImportacion> {
  const resumen: ResumenImportacion = { creados: 0, actualizados: 0, errores: [], avisos: [] }

  for (let i = 0; i < filas.length; i += TANDA) {
    const { data, error } = await supabase.rpc(funcion, parametros(filas.slice(i, i + TANDA)))
    if (error) throw new Error(`No se pudo importar desde la fila ${i + 1}: ${error.message}`)

    for (const cruda of (data ?? []) as ResultadoFila[]) {
      const fila = { ...cruda, fila: cruda.fila + i }
      if (fila.resultado === 'error') resumen.errores.push(fila)
      else {
        if (fila.resultado === 'creado') resumen.creados++
        else resumen.actualizados++
        if (fila.detalle) resumen.avisos.push(fila)
      }
    }

    onAvance?.(Math.min(i + TANDA, filas.length), filas.length)
  }

  return resumen
}

/** Clientes, con el saldo que debe cada uno a la fecha del corte. */
export function importarClientes(
  filas: Record<string, string>[],
  fechaSaldo: string,
  onAvance?: (procesadas: number, total: number) => void,
): Promise<ResumenImportacion> {
  return importarEnTandas(
    'importar_clientes',
    (tanda) => ({ p_filas: tanda, p_fecha_saldo: fechaSaldo }),
    filas,
    onAvance,
  )
}

/** Proveedores, con lo que se les debe a la fecha del corte. */
export function importarSaldosProveedores(
  filas: Record<string, string>[],
  fecha: string,
  onAvance?: (procesadas: number, total: number) => void,
): Promise<ResumenImportacion> {
  return importarEnTandas(
    'importar_saldos_proveedores',
    (tanda) => ({ p_filas: tanda, p_fecha: fecha }),
    filas,
    onAvance,
  )
}

/** La ficha de los proveedores (sin el saldo, que tiene su planilla). */
export function importarProveedores(
  filas: Record<string, string>[],
  _fecha: string,
  onAvance?: (procesadas: number, total: number) => void,
): Promise<ResumenImportacion> {
  return importarEnTandas('importar_proveedores', (tanda) => ({ p_filas: tanda }), filas, onAvance)
}

/*
  ─────────────────────────────────────────────────────────────
  Lo que ya está, para comparar antes de importar

  Se trae entero —son unos miles de renglones cortos— y se compara en la
  pantalla. Pedirlo por los códigos de la planilla obligaría a mandar
  miles de códigos en la consulta, que no entra en una dirección.
  ─────────────────────────────────────────────────────────────
*/

export async function todos(
  tabla: 'producto' | 'cliente' | 'proveedor',
  columnas: string,
  filtrar: <Q extends { is: (c: string, v: null) => Q; eq: (c: string, v: string) => Q }>(q: Q) => Q = (q) => q,
): Promise<Record<string, unknown>[]> {
  const filas: Record<string, unknown>[] = []
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await filtrar(supabase.from(tabla).select(columnas).is('eliminado_en', null))
      .order('id')
      .range(desde, desde + 999)
    if (error) throw new Error(`No se pudo leer lo que ya está cargado: ${error.message}`)
    filas.push(...((data ?? []) as unknown as Record<string, unknown>[]))
    if (!data || data.length < 1000) return filas
  }
}

/*
  Con lo que vive en otras tablas —los códigos de barra, el aviso de
  stock propio, el envase del que sale— para poder compararlo y para
  bajarlo en la planilla. El costo, sólo si se puede ver.
*/
export async function productosActuales(verCostos: boolean) {
  const [productos, costos] = await Promise.all([losProductos(), verCostos ? losCostos() : null])
  return costos ? productos.map((p) => ({ ...p, costo: costos.get(p.id as string) ?? null })) : productos
}

async function losCostos(): Promise<Map<string, number>> {
  const filas = await todasLasFilas<{ producto_id: string; costo: number }>((desde, hasta) =>
    supabase.from('vista_stock').select('producto_id, costo').not('costo', 'is', null).order('producto_id').range(desde, hasta),
  )
  return new Map(filas.map((f) => [f.producto_id, f.costo]))
}

function losProductos() {
  return todos(
    'producto',
    `id, codigo, nombre_interno, nombre_publico, precio_venta, unidad_medida, peso_kg,
     unidades_por_bulto, es_producto_veterinario, requiere_receta, es_fitosanitario, categoria_id,
     cantidad_por_envase, alicuota:alicuota_iva_id(porcentaje), marca:marca_id(nombre),
     categoria:categoria_id(nombre), envase:envase_id(codigo),
     codigos:producto_codigo_barra(codigo, es_principal, eliminado_en),
     umbral:umbral_stock(bajo, critico, ambito, eliminado_en)`,
    (q) => q.eq('umbral.ambito', 'producto').is('umbral.eliminado_en', null),
  )
}

export function clientesActuales() {
  return todos(
    'cliente',
    `codigo, nombre, condicion_iva_id, numero_documento, calle, localidad, provincia, codigo_postal,
     telefono, email, cuenta_corriente, limite_credito, dias_vencimiento`,
  )
}

export function proveedoresActuales() {
  return todos(
    'proveedor',
    `codigo, nombre, nombre_fantasia, condicion_iva_id, numero_documento, domicilio, localidad, provincia,
     telefono, email, contacto, cbu, alias, minimo_tipo, minimo_valor, observaciones`,
  )
}
