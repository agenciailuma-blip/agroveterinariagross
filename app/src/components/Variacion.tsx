import type { Comparacion } from '@/lib/api/metricas'

/*
  El porcentaje debajo del importe: ↑ +12% que ayer.

  Sube y baja NO son verde y rojo por sí solos. En una veterinaria una
  baja del día puede ser un feriado y una suba puede ser una sola venta
  grande de agroquímicos; teñir el número de rojo lo convierte en una
  alarma que nadie pidió. El color marca la dirección, el juicio lo hace
  quien mira.

  Lo usan el Resumen y la pestaña Ventas de Reportes.
*/
export default function Variacion({ c, className = 'mt-2' }: { c: Comparacion; className?: string }) {
  if (c.sentido === 'sin_base') {
    return <p className={`${className} text-xs text-piedra-400`}>{c.texto}</p>
  }

  const flecha = c.sentido === 'sube' ? '↑' : c.sentido === 'baja' ? '↓' : '→'
  const color =
    c.sentido === 'sube'
      ? 'text-verde-700'
      : c.sentido === 'baja'
        ? 'text-amber-700'
        : 'text-piedra-500'

  return (
    <p className={`${className} text-xs font-medium ${color}`}>
      <span aria-hidden="true">{flecha} </span>
      {c.texto}
    </p>
  )
}
