import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { db } from '@/lib/local/db'
import { textoDeBusqueda } from '@/lib/busquedaProductos'
import { useListaConFlechas } from '@/lib/buscador'
import { alLlegarAlFondo, useProductosDeATandas } from '@/lib/productosDeATandas'
import '@/index.css'

/*
  Pedido de Lucas del 15/12: Royal tiene 65 variedades y la lista cortaba
  a las 40. Se cargan 65 productos inventados en la base local de esta
  pestaña (la misma que usa el mostrador) y se busca con el mismo hook que
  el punto de venta. Nada sale de la computadora.
*/
async function sembrar() {
  if ((await db.producto.count()) >= 65) return
  const filas = Array.from({ length: 65 }, (_, i) => {
    const nombre = `ROYAL CAT VARIEDAD ${String(i + 1).padStart(2, '0')} x 1,5`
    const codigo = String(9000 + i)
    return {
      id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`,
      codigo,
      nombre_interno: nombre,
      nombre_publico: null,
      busqueda: textoDeBusqueda(codigo, nombre, null),
      precio_venta: 40000 + i * 500,
      unidad_medida: 'unidad',
      alicuota_iva_id: 5,
      condicion_iva: 'gravado',
      activo: true,
      eliminado_en: null,
      envase_id: null,
      categoria_id: null,
      actualizado_en: '2026-12-15T00:00:00Z',
    }
  })
  await db.producto.bulkPut(filas as never)
  await db.saldo.bulkPut(filas.map((f, i) => ({ producto_id: f.id, cantidad: i % 7, actualizado_en: f.actualizado_en })) as never)
}

function Buscador() {
  const [texto, setTexto] = useState('royal')
  const [listo, setListo] = useState(false)
  useEffect(() => void sembrar().then(() => setListo(true)), [])
  const { resultados, hayMas, cargarMas } = useProductosDeATandas(texto.trim(), listo && texto.trim().length >= 2)
  const encontrados = resultados.data ?? []
  const flechas = useListaConFlechas(encontrados, () => {}, (p) => p.producto_id)
  useEffect(() => {
    if (encontrados.length && flechas.marcado >= encontrados.length - 5) cargarMas()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flechas.marcado, encontrados.length])

  return (
    <div className="mx-auto max-w-2xl p-4">
      <input
        autoFocus
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        onKeyDown={(e) => flechas.teclas(e)}
        className="w-full rounded-xl px-4 py-3 ring-1 ring-borde"
      />
      <p id="cuantos" className="my-2 text-xs text-piedra-400">
        {encontrados.length} en la lista
      </p>
      <div
        ref={(el) => {
          flechas.lista.current = el
        }}
        onScroll={alLlegarAlFondo(cargarMas)}
        className="max-h-[70vh] overflow-y-auto rounded-xl bg-white shadow-lg ring-1 ring-borde"
      >
        {encontrados.map((p, i) => (
          <button
            key={p.producto_id}
            data-marcado={i === flechas.marcado}
            className={`flex w-full justify-between gap-4 border-b border-piedra-100 px-4 py-2.5 text-left ${
              i === flechas.marcado ? 'fila-marcada' : ''
            }`}
          >
            <span className="truncate">{p.nombre_interno}</span>
            <span className="shrink-0 tabular-nums">{p.precio_venta}</span>
          </button>
        ))}
        {hayMas && (
          <p className="px-4 py-3 text-center text-sm text-piedra-400">
            {resultados.isFetching ? 'Cargando más…' : 'Bajá para ver más'}
          </p>
        )}
      </div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={new QueryClient()}>
    <Buscador />
  </QueryClientProvider>,
)
