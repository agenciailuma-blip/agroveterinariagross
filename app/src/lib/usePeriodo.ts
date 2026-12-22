import { useState } from 'react'
import { hoyEnObera } from '@/lib/api/cheques'
import { rangoDe, type Periodo } from '@/lib/api/reportes'

/*
  El período elegido en un reporte. Una pantalla con pestañas lo guarda
  arriba y se lo pasa a cada una: si no, al cambiar de pestaña vuelve a
  «Este mes» y se comparan números de meses distintos sin notarlo.
*/
export function usePeriodo() {
  const hoy = hoyEnObera()
  const [periodo, setPeriodo] = useState<Periodo | 'otro'>('este_mes')
  const [propio, setPropio] = useState(() => rangoDe('este_mes', hoy))
  return { periodo, setPeriodo, propio, setPropio }
}

export type PeriodoElegido = ReturnType<typeof usePeriodo>
