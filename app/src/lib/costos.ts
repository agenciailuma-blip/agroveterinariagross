/*
  Quién ve los costos: quien tiene «Ver reportes» o «Ver compras».

  Es la misma regla que `app.puede_ver_costos()` en la base, que es la que
  manda: `vista_stock` y las vistas de inventario entregan el costo vacío a
  quien no puede. Acá sólo se decide qué columnas mostrar, para no poner una
  columna vacía. El costo de un producto se lee siempre de `vista_stock`, nunca
  de `producto`.
*/
export function puedeVerCostos(tienePermiso: (clave: string) => boolean): boolean {
  return tienePermiso('reportes.ver') || tienePermiso('compras.ver')
}
