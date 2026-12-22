import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { ReporteVentas } from '@/components/ReportesAvanzados'
import { ReporteEquipo } from '@/components/ReporteEquipo'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import Paginador from '@/components/Paginador'
import { usePeriodo, type PeriodoElegido } from '@/lib/usePeriodo'
import { useOrden } from '@/lib/useOrden'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import { hoyEnObera } from '@/lib/api/cheques'
import {
  CORTES,
  PERIODOS,
  agrupar,
  deudaPorOrigen,
  estadisticasMayorista,
  masVendidos,
  porcentajeCobrado,
  rangoDe,
  totales,
  type Corte,
  type Grupo,
  type Periodo,
} from '@/lib/api/estadisticasMayorista'
import { enCastellano } from '@/lib/errores'
import { moneda, numero } from '@/lib/tipos'
import { campoDeFiltro, tarjeta } from '@/estilos'

/*
  ─────────────────────────────────────────────────────────────
  Las estadísticas del mayorista

  Fase 03, punto 5.5. Lo vendido, los pedidos, la deuda, cuánto se
  cobró y lo más vendido, por cliente, ciudad, ruta o zona. Arriba, todo
  junto; tocar una fila muestra lo más vendido de esa fila.

  La deuda y lo vencido son de hoy; lo demás, del período elegido.

  Desde el 22/12 tiene además Ventas y Vendedores: los mismos reportes que
  la veterinaria tiene en Reportes, con las ventas del mayorista. Muestran
  costos y márgenes, así que piden «Ver reportes» (y Vendedores, además,
  «Ver todas las ventas»), igual que allá. La base lo frena igual.
  ─────────────────────────────────────────────────────────────
*/
type Pestana = 'resumen' | 'ventas' | 'vendedores'

const PESTANAS: [Pestana, string][] = [
  ['resumen', 'Resumen'],
  ['ventas', 'Ventas'],
  ['vendedores', 'Vendedores'],
]

export default function MayoristaEstadisticas() {
  const { tienePermiso } = useAuth()
  const [params, setParams] = useSearchParams()
  const periodo = usePeriodo()
  const reportes = tienePermiso('reportes.ver')
  if (!reportes && !tienePermiso('mayorista.atender')) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
        No tenés permiso para ver las estadísticas del mayorista.
      </p>
    )
  }
  const visibles = PESTANAS.filter(([p]) => p === 'resumen' || (reportes && (p !== 'vendedores' || tienePermiso('ventas.ver_todas'))))
  const pedida = params.get('ver')
  const pestana = visibles.find(([p]) => p === pedida)?.[0] ?? 'resumen'

  return (
    <div className="space-y-5">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight text-tinta">Estadísticas del mayorista</h1>
        <p className="text-sm text-piedra-500">Sólo lo que se vende por pedido mayorista. Lo de la veterinaria está en Reportes.</p>
      </div>

      {visibles.length > 1 && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-borde">
          {visibles.map(([p, texto]) => (
            <button
              key={p}
              role="tab"
              aria-selected={pestana === p}
              onClick={() => setParams(p === 'resumen' ? {} : { ver: p }, { replace: true })}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                pestana === p ? 'border-marca-700 text-marca-700' : 'border-transparent text-piedra-500 hover:text-tinta'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>
      )}

      {pestana === 'ventas' ? (
        <ReporteVentas parte="mayorista" compartido={periodo} />
      ) : pestana === 'vendedores' ? (
        <ReporteEquipo parte="mayorista" compartido={periodo} />
      ) : (
        <Resumen compartido={periodo} />
      )}
    </div>
  )
}

function Resumen({ compartido }: { compartido: PeriodoElegido }) {
  const hoy = hoyEnObera()
  const { periodo, setPeriodo, propio, setPropio } = compartido
  const [corte, setCorte] = useState<Corte>('ruta')
  const [elegido, setElegido] = useState<string | null>(null)

  const { desde, hasta } = periodo === 'otro' ? propio : rangoDe(periodo, hoy)
  const valido = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde <= hasta

  const datos = useQuery({
    queryKey: ['mayorista-estadisticas', desde, hasta],
    queryFn: () => estadisticasMayorista(desde, hasta),
    enabled: valido,
  })

  const clientes = datos.data?.clientes ?? []
  const grupos = useMemo(() => agrupar(datos.data?.clientes ?? [], corte), [datos.data, corte])
  const total = totales(clientes)
  const grupo = grupos.find((g) => g.clave === elegido) ?? null
  const top = masVendidos(datos.data?.productos ?? [], grupo ? grupo.clientes : null)
  const cobrado = porcentajeCobrado(total)
  const deuda = deudaPorOrigen(clientes)
  // «De antes» sólo si el período llega hasta hoy: en uno que ya terminó, lo demás también puede ser
  // posterior. «Otros cargos»: las notas de débito y percepciones sueltas no tienen vencimiento y caen ahí.
  const otras = hasta >= hoy ? 'de antes u otros cargos' : 'de otras fechas u otros cargos'

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(PERIODOS) as Periodo[]).map((p) => (
          <button
            key={p}
            onClick={() => setPeriodo(p)}
            className={`rounded-full px-3 py-1 text-sm ring-1 ${
              periodo === p ? 'bg-marca-700 text-white ring-marca-700' : 'text-marca-700 ring-borde hover:bg-marca-50'
            }`}
          >
            {PERIODOS[p]}
          </button>
        ))}
        <button
          onClick={() => {
            setPropio({ desde, hasta })
            setPeriodo('otro')
          }}
          className={`rounded-full px-3 py-1 text-sm ring-1 ${
            periodo === 'otro' ? 'bg-marca-700 text-white ring-marca-700' : 'text-marca-700 ring-borde hover:bg-marca-50'
          }`}
        >
          Otras fechas
        </button>
      </div>
      {periodo === 'otro' && (
        <div className="flex flex-wrap items-center gap-2 text-sm text-piedra-600">
          <span>Del</span>
          <input
            type="date"
            value={propio.desde}
            onChange={(e) => setPropio({ ...propio, desde: e.target.value })}
            className={campoDeFiltro}
          />
          <span>al</span>
          <input
            type="date"
            value={propio.hasta}
            onChange={(e) => setPropio({ ...propio, hasta: e.target.value })}
            className={campoDeFiltro}
          />
          {!valido && <span className="text-xs text-red-700">La primera fecha va antes que la segunda.</span>}
        </div>
      )}

      {datos.isPending && valido ? (
        <p className="text-sm text-piedra-500">Cargando…</p>
      ) : datos.isError ? (
        <p role="alert" className="text-sm text-red-700">
          {enCastellano(datos.error, 'No se pudieron leer las estadísticas.')}
        </p>
      ) : clientes.length === 0 ? (
        <div className="grid place-items-center rounded-xl border border-dashed border-borde bg-white/60 px-4 py-12">
          <p className="text-center text-sm text-piedra-400">Todavía no hay clientes mayoristas.</p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Dato
              titulo="Vendido"
              valor={moneda.format(total.vendido)}
              detalle={`${cantidad(total.ventas, 'venta', 'ventas')} · ${numero.format(total.unidades)} unidades`}
            />
            <Dato
              titulo="Pedidos"
              valor={numero.format(total.pedidos)}
              detalle={`de ${cantidad(clientes.filter((c) => c.pedidos > 0).length, 'cliente', 'clientes')}`}
            />
            <Dato
              titulo="Deuda hoy"
              valor={moneda.format(total.saldo)}
              detalle={total.vencido > 0.009 ? `${moneda.format(total.vencido)} vencido` : 'Nada vencido'}
              mas={
                deuda.del_periodo > 0.009 || deuda.de_otras > 0.009
                  ? `${moneda.format(deuda.del_periodo)} de este período y ${moneda.format(deuda.de_otras)} ${otras}${
                      deuda.a_favor > 0.009 ? `, menos ${moneda.format(deuda.a_favor)} a favor de clientes` : ''
                    }`
                  : undefined
              }
              alerta={total.vencido > 0.009}
            />
            <Dato
              titulo="Cobrado de lo vendido a cuenta"
              valor={cobrado === null ? '—' : moneda.format(total.cargado - total.pendiente)}
              detalle={
                cobrado === null
                  ? 'No se cargó nada a cuenta'
                  : `${cobrado} % de ${moneda.format(total.cargado)} vendido a cuenta en el período`
              }
              mas={cobrado === null ? undefined : total.pendiente > 0.009 ? `Faltan ${moneda.format(total.pendiente)}` : 'No falta nada'}
              nota={cobrado === null ? undefined : 'Una devolución o anulación cuenta como pagada.'}
            />
          </div>

          <div className="flex rounded-lg bg-piedra-100 p-0.5 text-sm sm:w-fit">
            {(Object.keys(CORTES) as Corte[]).map((c) => (
              <button
                key={c}
                onClick={() => {
                  setCorte(c)
                  setElegido(null)
                }}
                className={`flex-1 rounded-md px-3 py-1.5 ${corte === c ? 'bg-white font-medium text-tinta shadow-sm' : 'text-piedra-500'}`}
              >
                {CORTES[c]}
              </button>
            ))}
          </div>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
            <TablaDeGrupos
              key={corte}
              grupos={grupos}
              corte={corte}
              periodo={`${desde}|${hasta}`}
              elegido={elegido}
              elegir={(clave) => setElegido(clave === elegido ? null : clave)}
            />

            <section className={`${tarjeta} min-w-0 self-start p-4`}>
              <h2 className="text-sm font-semibold text-tinta">Lo más vendido</h2>
              <p className="text-xs [overflow-wrap:anywhere] text-piedra-500">
                {grupo ? grupo.nombre : 'A todos los mayoristas'}
                {grupo && (
                  <button onClick={() => setElegido(null)} className="ml-2 text-marca-700 hover:underline">
                    Ver todos
                  </button>
                )}
              </p>
              {top.length === 0 ? (
                <p className="mt-3 text-sm text-piedra-400">Nada vendido en el período.</p>
              ) : (
                <ol className="mt-3 space-y-2">
                  {top.map((p, i) => (
                    <li key={p.producto_id} className="flex items-baseline gap-2 text-sm">
                      <span className="w-5 shrink-0 text-right text-xs text-piedra-400">{i + 1}</span>
                      <span className="min-w-0 flex-1 [overflow-wrap:anywhere] text-tinta">{p.nombre}</span>
                      <span className="shrink-0 text-right tabular-nums">
                        <span className="block font-medium text-tinta">{moneda.format(p.vendido)}</span>
                        <span className="block text-xs text-piedra-500">{numero.format(p.unidades)} u.</span>
                      </span>
                    </li>
                  ))}
                </ol>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  )
}

const cantidad = (n: number, uno: string, varios: string) => (n === 1 ? `1 ${uno}` : `${numero.format(n)} ${varios}`)

const fechaCorta = (iso: string) =>
  new Date(iso).toLocaleDateString('es-AR', { day: 'numeric', month: 'numeric', year: '2-digit' })

function Dato({ titulo, valor, detalle, mas, nota, alerta }: { titulo: string; valor: string; detalle: string; mas?: string; nota?: string; alerta?: boolean }) {
  return (
    <div className={`${tarjeta} min-w-0 p-4`}>
      <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{titulo}</p>
      <p className={`mt-1 text-base font-semibold break-all tabular-nums sm:text-lg ${alerta ? 'text-red-700' : 'text-tinta'}`}>{valor}</p>
      <p className="mt-0.5 text-xs text-piedra-500">{detalle}</p>
      {mas && <p className="mt-0.5 text-xs text-piedra-500">{mas}</p>}
      {nota && <p className="mt-0.5 text-xs text-piedra-400">{nota}</p>}
    </div>
  )
}

/*
  Cada cliente (o ciudad, ruta, zona) con sus números. Tocar el nombre
  muestra al costado lo más vendido de esa fila. Sin ordenar por ninguna
  columna, el que más compró va arriba.
*/
function TablaDeGrupos({
  grupos,
  corte,
  periodo,
  elegido,
  elegir,
}: {
  grupos: Grupo[]
  corte: Corte
  periodo: string
  elegido: string | null
  elegir: (clave: string) => void
}) {
  const orden = useOrden('mayorista-estadisticas', grupos, {
    nombre: (g) => g.nombre,
    pedidos: (g) => g.pedidos,
    unidades: (g) => g.unidades,
    vendido: (g) => g.vendido,
    debe: (g) => g.saldo,
    cobrado: (g) => porcentajeCobrado(g),
  })
  const enPantalla = usePaginaEnPantalla('mayorista-estadisticas', orden.filas, [corte, periodo, orden.orden])
  const th = 'px-3 py-2.5 font-medium sm:px-4'
  const td = 'px-3 py-2.5 sm:px-4'
  return (
    <div className={`${tarjeta} min-w-0 self-start overflow-hidden`}>
      <table className="w-full table-auto text-sm">
        <thead>
          <tr className="border-b border-borde text-left text-xs text-piedra-500">
            <EncabezadoOrdenable columna="nombre" orden={orden} className={`${th} w-full`}>{CORTES[corte]}</EncabezadoOrdenable>
            <EncabezadoOrdenable columna="pedidos" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap 2xl:table-cell`}>Pedidos</EncabezadoOrdenable>
            <EncabezadoOrdenable columna="unidades" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap 2xl:table-cell`}>Unidades</EncabezadoOrdenable>
            <EncabezadoOrdenable columna="vendido" orden={orden} derecha className={`${th} text-right whitespace-nowrap`}>Vendido</EncabezadoOrdenable>
            <EncabezadoOrdenable columna="cobrado" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap sm:table-cell`}>Cobrado</EncabezadoOrdenable>
            <EncabezadoOrdenable columna="debe" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap sm:table-cell`}>Debe hoy</EncabezadoOrdenable>
          </tr>
        </thead>
        <tbody>
          {enPantalla.filas.map((g) => {
            const cobrado = porcentajeCobrado(g)
            const debe = g.saldo > 0.009 ? moneda.format(g.saldo) : g.saldo < -0.009 ? `${moneda.format(-g.saldo)} a favor` : 'No debe'
            const vencido = g.vencido > 0.009 && <span className="block text-xs font-medium text-red-700">{moneda.format(g.vencido)} vencido</span>
            return (
              <tr
                key={g.clave}
                onClick={() => elegir(g.clave)}
                className={`cursor-pointer border-b border-borde align-top last:border-0 hover:bg-marca-50/40 ${g.clave === elegido ? 'bg-marca-50/60' : ''}`}
              >
                <td className={`${td} min-w-0`}>
                  <button type="button" aria-pressed={g.clave === elegido} className="text-left font-medium [overflow-wrap:anywhere] text-tinta">
                    {g.nombre}
                  </button>
                  <span className="block text-xs text-piedra-500">
                    {corte !== 'cliente' && `${cantidad(g.clientes.length, 'cliente', 'clientes')} · `}
                    <span className="2xl:hidden">
                      {cantidad(g.pedidos, 'pedido', 'pedidos')} · {cantidad(g.unidades, 'unidad', 'unidades')}
                      {g.ultimo_pedido_en && ' · '}
                    </span>
                    {g.ultimo_pedido_en && `último el ${fechaCorta(g.ultimo_pedido_en)}`}
                  </span>
                  {/* En el teléfono no entran las columnas: van debajo del nombre. */}
                  <span className="block text-xs text-piedra-500 sm:hidden">
                    {g.saldo > 0.009 ? `Debe ${debe}` : debe} · {cobrado === null ? 'sin cargos a cuenta' : `cobrado ${cobrado}\u00a0%`}
                    {vencido}
                  </span>
                </td>
                <td className={`${td} hidden text-right tabular-nums text-piedra-700 2xl:table-cell`}>{numero.format(g.pedidos)}</td>
                <td className={`${td} hidden text-right tabular-nums text-piedra-700 2xl:table-cell`}>{numero.format(g.unidades)}</td>
                <td className={`${td} text-right whitespace-nowrap tabular-nums text-tinta`}>{moneda.format(g.vendido)}</td>
                <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell`}>{cobrado === null ? '—' : `${cobrado} %`}</td>
                <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell`}>
                  {debe}
                  {vencido}
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
      <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
    </div>
  )
}
