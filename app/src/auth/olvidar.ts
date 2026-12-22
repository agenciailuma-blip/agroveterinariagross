import type { QueryClient } from '@tanstack/react-query'

/**
  Lo consultado queda unos minutos en memoria. Si en la misma ventana entra otra
  persona, no tiene que ver lo que consultó la anterior: puede tener permisos
  que ella no (los costos, por ejemplo).

  Al salir se vacía sin volver a pedir nada: sin sesión la base contesta «cero
  filas», y esa lista vacía le quedaría a quien entre después. Si ya hay otra
  persona, lo que está en pantalla se vuelve a pedir con sus permisos.

  Nunca `qc.clear()`: se llevaría también lo que se está guardando.
*/
export function olvidarLoConsultado(qc: QueryClient, hayAlguien: boolean) {
  if (!hayAlguien) {
    qc.getQueryCache().clear()
    return
  }
  qc.removeQueries({ type: 'inactive' })
  void qc.resetQueries()
}
