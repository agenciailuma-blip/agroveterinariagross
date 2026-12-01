import { moneda } from '@/lib/tipos'

/*
  El aviso antes de dar por buena una cantidad fuera de lo común.

  El 30/11 un renglón salió con 9.800 kg en vez de 1 —$96.040.000— y la
  venta quedó cobrada. No se pone un tope: se pregunta, y quien vende
  decide. Los dos límites los eligió Francisco el 01/12.
*/
export const CANTIDAD_A_REVISAR = 500
export const IMPORTE_A_REVISAR = 2_000_000

interface Renglon {
  descripcion: string
  cantidad: number
  precio_unitario: number
  /** La caja no la trae en los renglones ya cargados. */
  unidad_medida?: string
}

// 500 gramos o mililitros es medio kilo: ahí sólo se mira el importe.
const UNIDADES_CHICAS = ['gramo', 'ml']

/** Desde 500 unidades, kilos o litros, o un renglón de más de $2.000.000. */
export function renglonesParaRevisar<T extends Renglon>(lineas: T[]): T[] {
  return lineas.filter(
    (l) =>
      (l.cantidad >= CANTIDAD_A_REVISAR && !UNIDADES_CHICAS.includes(l.unidad_medida ?? '')) ||
      l.cantidad * l.precio_unitario > IMPORTE_A_REVISAR,
  )
}

// Hasta tres decimales, como en el renglón.
const formatoCantidad = new Intl.NumberFormat('es-AR', { maximumFractionDigits: 3 })

function cantidadConUnidad(l: Renglon) {
  if (!l.unidad_medida) return formatoCantidad.format(l.cantidad)
  const unidad =
    l.unidad_medida === 'unidad' ? (l.cantidad === 1 ? 'unidad' : 'unidades') : l.unidad_medida
  return `${formatoCantidad.format(l.cantidad)} ${unidad}`
}

// Con más, la ventana no entra en la pantalla y los botones quedan afuera.
const A_LA_VISTA = 3

/** La pregunta, o `null` si no hay nada que preguntar. */
export function preguntaPorCantidades(lineas: Renglon[]) {
  const revisar = renglonesParaRevisar(lineas)
  if (!revisar.length) return null

  const renglones = revisar
    .slice(0, A_LA_VISTA)
    .map(
      (l) =>
        `${l.descripcion}\n${cantidadConUnidad(l)} × ${moneda.format(l.precio_unitario)} = ${moneda.format(l.cantidad * l.precio_unitario)}`,
    )
  const resto = revisar.length - A_LA_VISTA
  if (resto > 0) renglones.push(resto === 1 ? 'Y un renglón más.' : `Y ${resto} renglones más.`)

  return {
    titulo: revisar.length === 1 ? '¿Está bien este renglón?' : '¿Están bien estos renglones?',
    detalle: renglones.join('\n\n'),
    aceptar: 'Sí, seguir',
    cancelar: 'Volver a corregir',
    // Ni Enter ni F10: se confirma tocando el botón, no de reflejo.
    soloConBoton: true,
  }
}

/*
  La caja, al corregir una venta: se pregunta sólo cuando el cambio es el
  que vuelve alto al renglón (`antes` es `null` si se agrega). Preguntar
  en cada toque de «+» sobre uno que ya lo era enseñaría a decir que sí.
*/
export function preguntaPorCambio(antes: Renglon | null, despues: Renglon) {
  if (antes && renglonesParaRevisar([antes]).length) return null
  const pregunta = preguntaPorCantidades([despues])
  return pregunta && { ...pregunta, cancelar: 'No cambiar' }
}
