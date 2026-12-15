import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { buscarProductosVenta } from '@/lib/api/ventas'
import { MAXIMO_RESULTADOS } from '@/lib/busquedaProductos'

/*
  ─────────────────────────────────────────────────────────────
  Los productos del buscador, de a tandas

  Pedido de Lucas del 15/12: Royal tiene 65 variedades y la lista
  cortaba a las 40, así que para ver las últimas había que escribir el
  nombre entero. Se traen de a MAXIMO_RESULTADOS (50) y, al llegar al
  fondo, la pantalla llama a `cargarMas` y vienen 50 más, sin tope.

  La cantidad va atada a lo buscado: una búsqueda nueva arranca de
  nuevo en 50. Mientras llega la tanda siguiente se siguen viendo las
  anteriores, para que la lista no parpadee ni salte arriba.
  ─────────────────────────────────────────────────────────────
*/
export function useProductosDeATandas(buscado: string, activo: boolean) {
  const [mas, setMas] = useState({ texto: '', cantidad: MAXIMO_RESULTADOS })
  const cantidad = mas.texto === buscado ? mas.cantidad : MAXIMO_RESULTADOS

  const resultados = useQuery({
    queryKey: ['venta-buscar', buscado, cantidad],
    queryFn: () => buscarProductosVenta(buscado, cantidad),
    enabled: activo,
    placeholderData: (anterior, consulta) => (consulta?.queryKey[1] === buscado ? anterior : undefined),
  })

  const hayMas = !!resultados.data && resultados.data.length >= cantidad

  function cargarMas() {
    if (!hayMas || resultados.isFetching) return
    setMas({ texto: buscado, cantidad: cantidad + MAXIMO_RESULTADOS })
  }

  return {
    resultados,
    hayMas,
    cargarMas,
    /** Se está trayendo una tanda más de lo mismo: la lista que se ve sigue valiendo. */
    cargandoMas: resultados.isFetching && cantidad > MAXIMO_RESULTADOS,
  }
}

/** Para el `onScroll` de la lista: cerca del fondo, pide la tanda siguiente. */
export function alLlegarAlFondo(cargarMas: () => void) {
  return (e: { currentTarget: HTMLElement }) => {
    const el = e.currentTarget
    if (el.scrollTop + el.clientHeight >= el.scrollHeight - 200) cargarMas()
  }
}
