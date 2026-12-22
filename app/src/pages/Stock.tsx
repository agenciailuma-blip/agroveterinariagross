import { Fragment, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import HistorialDeStock from '@/components/HistorialDeStock'
import { useAuth } from '@/auth/AuthProvider'
import { listarDepositos, stockPorDeposito } from '@/lib/api/depositos'
import { comoTexto, listarStock, resumenStock } from '@/lib/api/stock'
import type { FiltroStock } from '@/lib/api/stock'
import { ESTADO_STOCK, moneda, numero } from '@/lib/tipos'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import { useOrden } from '@/lib/useOrden'
import { puedeVerCostos } from '@/lib/costos'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'
import type { Columnas } from '@/lib/orden'

/*
  Stock — sugerencia 2 de Lucas.

  Hasta ahora el stock era una columna de Productos y un conteo en
  Inventario. Ninguna de las dos contesta la pregunta de todos los días,
  que es **qué hay que pedir**.

  Por eso esta pantalla arranca filtrada en lo que necesita una decisión
  y ordenada por urgencia, en vez de listar los 2.261 productos. Mirar
  el catálogo entero para encontrar los ocho que faltan es el trabajo
  que esta pantalla existe para sacar.

  Con más de un depósito, arriba se elige cuál mirar. «Todos» es el
  total —lo que hay que pedir al proveedor— con una columna por
  depósito al lado, que es lo que dice qué hay que llevar de un local al
  otro. Con un depósito solo, el selector no aparece y la pantalla es la
  de siempre.
*/

const FILTROS: { valor: FiltroStock; etiqueta: string }[] = [
  { valor: 'atencion', etiqueta: 'Hay que mirarlos' },
  { valor: 'sobrevendido', etiqueta: 'Sobrevendidos' },
  { valor: 'critico', etiqueta: 'Críticos' },
  { valor: 'bajo', etiqueta: 'Stock bajo' },
  { valor: 'todos', etiqueta: 'Todos' },
]

export default function Stock() {
  const { tienePermiso } = useAuth()
  const [filtro, setFiltro] = useState<FiltroStock>('atencion')
  const [texto, setTexto] = useState('')
  const [debounced, setDebounced] = useState('')
  const [copiado, setCopiado] = useState(false)
  // null es «todos»: el total de cada producto.
  const [deposito, setDeposito] = useState<string | null>(null)
  // El producto que tiene abiertos sus movimientos, si hay uno.
  const [conMovimientos, setConMovimientos] = useState<string | null>(null)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(texto.trim()), 250)
    return () => clearTimeout(t)
  }, [texto])

  const puedeVer = tienePermiso('stock.ver')
  // «Reponer costaría» deja sacar el costo: sólo para quien puede verlo.
  const verCostos = puedeVerCostos(tienePermiso)

  const depositos = useQuery({ queryKey: ['depositos'], queryFn: listarDepositos, enabled: puedeVer })
  const activos = (depositos.data ?? []).filter((d) => d.activo)
  const variosDepositos = activos.length > 1

  const filas = useQuery({
    queryKey: ['stock', filtro, debounced, deposito],
    queryFn: () => listarStock(filtro, debounced, deposito),
    enabled: puedeVer,
  })

  const resumen = useQuery({
    queryKey: ['stock-resumen', deposito],
    queryFn: () => resumenStock(deposito),
    enabled: puedeVer,
  })

  // Con «todos», cuánto hay en cada depósito de lo que está en pantalla.
  const ids = useMemo(() => (filas.data ?? []).map((f) => f.producto_id), [filas.data])
  const porDeposito = useQuery({
    queryKey: ['stock-por-deposito', ids],
    queryFn: () => stockPorDeposito(ids),
    enabled: puedeVer && variosDepositos && deposito === null && ids.length > 0,
  })
  const columnasPorDeposito = variosDepositos && deposito === null ? activos : []

  // Una columna por depósito, más las fijas.
  const columnasDeOrden: Columnas<NonNullable<typeof filas.data>[number]> = {
    producto: (f) => f.nombre_interno,
    quedan: (f) => Number(f.cantidad),
    avisa: (f) => Number(f.umbral_bajo),
    estado: (f) => ESTADO_STOCK[f.estado].etiqueta,
  }
  if (verCostos) {
    columnasDeOrden.reponer = (f) => {
      const faltan = Math.max(0, f.umbral_bajo - (f.envase_id ? Number(f.disponible) : f.cantidad))
      return f.costo ? faltan * Number(f.costo) : null
    }
  }
  for (const d of columnasPorDeposito) {
    columnasDeOrden[`deposito-${d.id}`] = (f) => porDeposito.data?.get(f.producto_id)?.get(d.id) ?? 0
  }
  const orden = useOrden('stock', filas.data, columnasDeOrden, [porDeposito.data, columnasPorDeposito.length, verCostos])
  const enPantalla = usePaginaEnPantalla('stock', orden.filas, [filtro, debounced, deposito, orden.orden])

  if (!puedeVer) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
        No tenés permiso para ver el stock.
      </p>
    )
  }

  async function copiarLista() {
    if (!filas.data?.length) return
    try {
      await navigator.clipboard.writeText(comoTexto(filas.data))
      setCopiado(true)
      setTimeout(() => setCopiado(false), 2500)
    } catch {
      // El portapapeles puede estar bloqueado. No es un error que valga
      // un cartel rojo: la lista está en pantalla y se puede leer.
      setCopiado(false)
    }
  }

  const r = resumen.data

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-tinta">Stock</h1>
          <p className="text-sm text-piedra-500">
            Qué hay que pedir. Ordenado por urgencia, no por nombre.
          </p>
        </div>
        {/*
          Contar y transferir no tienen botón acá: son las pestañas de al
          lado, en la barra de arriba.
        */}
        <div className="flex gap-2">
          <button
            onClick={copiarLista}
            disabled={!filas.data?.length}
            className="rounded-lg bg-marca-700 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600 disabled:opacity-40"
          >
            {copiado ? 'Copiada' : 'Copiar la lista'}
          </button>
        </div>
      </div>

      {variosDepositos && (
        <div className="flex flex-wrap gap-1 rounded-lg bg-piedra-100 p-1" role="group" aria-label="Depósito">
          {[{ id: null as string | null, nombre: 'Todos los depósitos' }, ...activos].map((d) => (
            <button
              key={d.id ?? 'todos'}
              onClick={() => setDeposito(d.id)}
              aria-pressed={deposito === d.id}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                deposito === d.id ? 'bg-white text-tinta shadow-sm' : 'text-piedra-500 hover:text-tinta'
              }`}
            >
              {d.nombre}
            </button>
          ))}
        </div>
      )}

      {/*
        Los cuatro números de arriba. Se leen de un vistazo desde el
        mostrador y son el motivo para entrar a la pantalla: si están
        todos en cero, no hace falta mirar nada más.
      */}
      {r && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {(
            [
              ['sobrevendido', r.sobrevendido],
              ['critico', r.critico],
              ['bajo', r.bajo],
              ['ok', r.ok],
            ] as const
          ).map(([estado, n]) => (
            <button
              key={estado}
              onClick={() => setFiltro(estado === 'ok' ? 'todos' : estado)}
              className="rounded-xl bg-white p-4 text-left shadow-sm ring-1 ring-borde transition-colors hover:bg-piedra-50"
            >
              <p className="text-2xl font-semibold tabular-nums text-tinta">{numero.format(n)}</p>
              <span
                className={`mt-1 inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${ESTADO_STOCK[estado].clase}`}
              >
                {ESTADO_STOCK[estado].etiqueta}
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1 rounded-lg bg-piedra-100 p-1">
          {FILTROS.map((f) => (
            <button
              key={f.valor}
              onClick={() => setFiltro(f.valor)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                filtro === f.valor ? 'bg-white text-tinta shadow-sm' : 'text-piedra-500 hover:text-tinta'
              }`}
            >
              {f.etiqueta}
            </button>
          ))}
        </div>
        <input
          type="search"
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Buscar por código o nombre"
          className="min-w-56 flex-1 rounded-lg border border-borde bg-white px-3 py-2 text-sm outline-none focus:border-marca-500"
        />
      </div>

      {filas.isPending ? (
        <p className="text-sm text-piedra-500">Cargando…</p>
      ) : !filas.data?.length ? (
        <div className="grid place-items-center rounded-xl border border-dashed border-borde bg-white/60 py-12 text-center">
          <p className="text-sm text-piedra-500">
            {filtro === 'atencion'
              ? 'No hay nada por debajo del umbral. No hay nada que pedir.'
              : 'Ningún producto en este estado.'}
          </p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl bg-white shadow-sm ring-1 ring-borde">
          {/*
            En el teléfono van tres columnas: qué es, cuánto queda y en qué
            estado está. Es lo que se mira parado en el depósito. El umbral y
            lo que costaría reponer aparecen desde tablet: con las cinco, en
            un teléfono el encabezado se encimaba y la última quedaba fuera
            de la pantalla.
          */}
          <table className="w-full text-sm">
            <thead className="border-b border-borde bg-piedra-50 text-left text-xs tracking-wide text-piedra-500 uppercase">
              <tr>
                <EncabezadoOrdenable columna="producto" orden={orden} className="px-4 py-2.5 font-medium">Producto</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="quedan" orden={orden} derecha className="py-2.5 text-right font-medium">
                  {columnasPorDeposito.length ? 'Total' : 'Quedan'}
                </EncabezadoOrdenable>
                {columnasPorDeposito.map((d) => (
                  <EncabezadoOrdenable key={d.id} columna={`deposito-${d.id}`} orden={orden} derecha className="hidden py-2.5 pl-3 text-right font-medium md:table-cell">
                    {d.nombre}
                  </EncabezadoOrdenable>
                ))}
                <EncabezadoOrdenable columna="avisa" orden={orden} derecha className="hidden py-2.5 text-right font-medium sm:table-cell">Avisa en</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="estado" orden={orden} className="px-3 py-2.5 font-medium">Estado</EncabezadoOrdenable>
                {verCostos && (
                  <EncabezadoOrdenable columna="reponer" orden={orden} derecha className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Reponer costaría</EncabezadoOrdenable>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-piedra-100">
              {enPantalla.filas.map((f) => {
                const e = ESTADO_STOCK[f.estado]
                /*
                  Cuánto costaría llevarlo al umbral bajo. Es una cuenta
                  aproximada y a propósito: sirve para priorizar entre
                  veinte faltantes cuando la plata no alcanza para todos.
                  La sugerencia fina de reposición según venta histórica
                  es la 8, y quedó para V3.
                */
                /*
                  Una suelta se compara con lo disponible —sus sueltas más lo
                  que se puede abrir—, igual que su estado: si no, con la caja
                  llena, diría que faltan pastillas.
                */
                const faltan = Math.max(0, f.umbral_bajo - (f.envase_id ? Number(f.disponible) : f.cantidad))
                const costo = f.costo ? faltan * Number(f.costo) : null
                const abierto = conMovimientos === f.producto_id
                return (
                  <Fragment key={f.producto_id}>
                  <tr>
                    <td className="px-4 py-2.5">
                      {/*
                        Tocar el nombre abre sus movimientos: es lo que se
                        mira cuando un número no cierra.
                      */}
                      <button
                        type="button"
                        onClick={() => setConMovimientos(abierto ? null : f.producto_id)}
                        aria-expanded={abierto}
                        className="text-left font-medium [overflow-wrap:anywhere] text-tinta hover:text-marca-700 hover:underline"
                        title="Ver los movimientos"
                      >
                        {f.nombre_interno}
                      </button>
                      <p className="font-mono text-xs break-all text-piedra-400">{f.codigo}</p>
                    </td>
                    <td className="py-2.5 text-right tabular-nums text-tinta">
                      {numero.format(f.cantidad)}
                      <span className="ml-1 text-xs text-piedra-400">
                        {f.envase_id ? 'sueltas' : f.unidad_medida}
                      </span>
                      {f.envase_id && (
                        <span className="block text-[11px] leading-tight text-piedra-400">
                          {numero.format(Number(f.disponible))} abriendo lo cerrado
                        </span>
                      )}
                    </td>
                    {columnasPorDeposito.map((d) => {
                      const n = porDeposito.data?.get(f.producto_id)?.get(d.id) ?? 0
                      return (
                        <td
                          key={d.id}
                          className={`hidden py-2.5 pl-3 text-right tabular-nums md:table-cell ${
                            n < 0 ? 'text-red-700' : 'text-piedra-600'
                          }`}
                        >
                          {porDeposito.isPending ? '…' : numero.format(n)}
                        </td>
                      )
                    })}
                    <td className="hidden py-2.5 text-right tabular-nums text-piedra-500 sm:table-cell">
                      {numero.format(f.umbral_bajo)}
                    </td>
                    <td className="px-3 py-2.5">
                      <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${e.clase}`}
                      >
                        {e.etiqueta}
                      </span>
                    </td>
                    {verCostos && (
                      <td className="hidden px-4 py-2.5 text-right tabular-nums text-piedra-600 sm:table-cell">
                        {costo === null ? (
                          <span className="text-xs text-piedra-300">sin costo cargado</span>
                        ) : (
                          <>
                            {moneda.format(costo)}
                            <span className="ml-1 text-xs text-piedra-400">
                              ({numero.format(faltan)})
                            </span>
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                  {abierto && (
                    <tr>
                      <td colSpan={(verCostos ? 5 : 4) + columnasPorDeposito.length} className="px-3 pb-3">
                        <HistorialDeStock
                          productoId={f.producto_id}
                          depositoId={deposito}
                          conDeposito={variosDepositos && deposito === null}
                          siempreAbierto
                        />
                      </td>
                    </tr>
                  )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
          <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
        </div>
      )}

      <p className="text-xs text-piedra-400">
        Tocá el nombre de un producto para ver sus movimientos. Con cuántos avisa cada uno se cambia en{' '}
        <Link to="/stock/avisos" className="font-medium text-marca-700 hover:underline">
          Avisos
        </Link>
        : el general y el de cada categoría; el de un producto solo, en su ficha.
        {variosDepositos &&
          ' Mirando un depósito solo, el estado se calcula con lo que hay en ese depósito contra el mismo umbral.'}
      </p>
    </div>
  )
}
