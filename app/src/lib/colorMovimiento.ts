/*
  Los colores de la cuenta corriente, para ubicar de un vistazo qué es
  cada renglón (pedido del 16/12, inspirado en el resumen de un corralón):
  verde lo que baja la deuda (cobranzas, notas de crédito), ámbar lo que
  la sube (ventas, notas de débito). Los ajustes van según su signo.
  Los usan la ficha del cliente y el resumen en PDF.
*/
export type LadoMovimiento = 'pago' | 'compra' | 'neutro'

export function ladoDeMovimiento(importe: number): LadoMovimiento {
  if (importe < 0) return 'pago'
  if (importe > 0) return 'compra'
  return 'neutro'
}

// Fondo y franja a la izquierda de cada renglón.
export const COLOR_RENGLON: Record<LadoMovimiento, string> = {
  pago: 'bg-verde-50 border-l-4 border-l-verde-500',
  compra: 'bg-amber-50 border-l-4 border-l-amber-400',
  neutro: 'border-l-4 border-l-transparent',
}

// El cuadradito de la referencia.
export const COLOR_MUESTRA: Record<Exclude<LadoMovimiento, 'neutro'>, string> = {
  pago: 'bg-verde-100 ring-1 ring-verde-500',
  compra: 'bg-amber-100 ring-1 ring-amber-400',
}
