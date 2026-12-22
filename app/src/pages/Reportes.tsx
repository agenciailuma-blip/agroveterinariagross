import { useQuery } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { ReporteMercaderia, ReporteVentas } from '@/components/ReportesAvanzados'
import { ReporteEquipo } from '@/components/ReporteEquipo'
import { useAuth } from '@/auth/AuthProvider'
import {
  obtenerMetricasDeVenta,
  ventasComparadas,
} from '@/lib/api/metricas'
import {
  deudaSinMayoristas,
  diasDeAtraso,
  totalesDeDeuda,
  urgencia,
  type DeudaDeCliente,
} from '@/lib/api/deuda'
import { moneda, numero } from '@/lib/tipos'
import { tarjeta } from '@/estilos'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import { useOrden } from '@/lib/useOrden'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'
import Variacion from '@/components/Variacion'

/*
  ─────────────────────────────────────────────────────────────
  Reportes

  Es el punto 9 del alcance —«métricas simples»— y la última pantalla de
  V1-A que faltaba.

  ─── QUÉ ESTÁ ACÁ Y QUÉ NO, QUE ES LA DECISIÓN DE LA PANTALLA ───

  Inicio es el vistazo al abrir el sistema: cuánto se vendió, qué está
  fallando. Reportes es donde se mira el negocio con tiempo, y por eso
  lo que trae es lo que Inicio no puede dar de un vistazo:

  · **Las ventas comparadas** contra el período anterior. El importe ya
    estaba en Inicio; lo que faltaba era contra qué leerlo.
  · **Quién debe y desde cuándo**, que no estaba en ninguna pantalla.
    La ficha del cliente muestra un cliente por vez y nunca el conjunto.

  Y lo que NO está es tan deliberado como lo que está. El listado de
  stock bajo ya es la pantalla de Stock, con sus filtros; el detalle de
  comprobantes ya es Facturación. Copiarlos acá no agregaría un dato y
  crearía dos lugares donde mirar lo mismo, que con el tiempo dejan de
  coincidir. Van como enlace.
  ─────────────────────────────────────────────────────────────
*/
/*
  ─── LAS PESTAÑAS ───

  Resumen es la pantalla de siempre. Mercadería y Ventas son los
  reportes avanzados del 23/11 (valor del stock, mercadería parada,
  ventas por canal y por rubro de ARCA, margen), en
  `components/ReportesAvanzados.tsx`. La pestaña va en la dirección
  —`?ver=ventas`— para que volver atrás deje donde se estaba.

  Equipo (21/12) son las estadísticas de cada vendedor, en
  `components/ReporteEquipo.tsx`. Pide además «Ver todas las ventas»:
  un vendedor no ve los números de sus compañeros. La base lo frena igual.
*/
type Pestana = 'resumen' | 'mercaderia' | 'ventas' | 'equipo'

const PESTANAS: [Pestana, string][] = [
  ['resumen', 'Resumen'],
  ['mercaderia', 'Mercadería'],
  ['ventas', 'Ventas'],
  ['equipo', 'Equipo'],
]

export default function Reportes() {
  const { tienePermiso } = useAuth()
  const [params, setParams] = useSearchParams()
  const avanzados = tienePermiso('reportes.ver')
  const veMayorista = avanzados || tienePermiso('mayorista.atender')
  const equipo = avanzados && tienePermiso('ventas.ver_todas')
  const visibles = PESTANAS.filter(([p]) => p !== 'equipo' || equipo)
  const pedida = params.get('ver') as Pestana | null
  const pestana: Pestana = avanzados && pedida && visibles.some(([p]) => p === pedida) ? pedida : 'resumen'

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-tinta">Reportes</h1>
        <p className="text-sm text-piedra-500">
          Cómo viene la veterinaria: el local y la tienda online.{' '}
          {veMayorista && (
            <>
              Lo del mayorista está en{' '}
              <Link to="/mayorista/estadisticas" className="font-medium text-marca-700 hover:underline">
                Mayorista → Estadísticas
              </Link>
              .
            </>
          )}
        </p>
      </div>

      {avanzados && (
        <div role="tablist" className="flex flex-wrap gap-1 border-b border-borde">
          {visibles.map(([p, texto]) => (
            <button
              key={p}
              role="tab"
              aria-selected={pestana === p}
              onClick={() => setParams(p === 'resumen' ? {} : { ver: p }, { replace: true })}
              className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${
                pestana === p
                  ? 'border-marca-700 text-marca-700'
                  : 'border-transparent text-piedra-500 hover:text-tinta'
              }`}
            >
              {texto}
            </button>
          ))}
        </div>
      )}

      {pestana === 'mercaderia' ? (
        <ReporteMercaderia />
      ) : pestana === 'ventas' ? (
        <ReporteVentas parte="veterinaria" />
      ) : pestana === 'equipo' ? (
        <ReporteEquipo parte="veterinaria" />
      ) : (
        <>
          <Ventas />

          {/*
            Sin permiso de cuenta corriente el bloque no se muestra. La base
            además devuelve la vista vacía, así que esto es para no dejar un
            panel en blanco sin explicar por qué.
          */}
          {tienePermiso('cuentacorriente.ver') && <Deuda />}

          <Enlaces />
        </>
      )}
    </div>
  )
}

/* ─── Las ventas, con contra qué compararlas ─── */

function Ventas() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['metricas-venta', 'veterinaria'],
    queryFn: () => obtenerMetricasDeVenta('veterinaria'),
  })

  if (isError) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-500 ring-1 ring-borde">
        No se pudieron traer los números de venta: para esto hace falta conexión con el servidor.
        El mostrador sigue vendiendo y cobrando igual.
      </p>
    )
  }

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-tinta">
        {data?.alcance === 'propio' ? 'Tus ventas' : 'Ventas de la veterinaria'}
      </h2>

      <div className="grid gap-4 sm:grid-cols-3">
        {isPending || !data
          ? ['Hoy', 'Últimos 7 días', 'Este mes'].map((t) => (
              <div key={t} className={`${tarjeta} p-5`}>
                <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{t}</p>
                <p className="mt-1 text-2xl font-semibold text-piedra-300">—</p>
                <p className="mt-1 text-xs text-piedra-400">cargando…</p>
              </div>
            ))
          : ventasComparadas(data).map((t) => (
              <div key={t.titulo} className={`${tarjeta} p-5`}>
                <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">
                  {t.titulo}
                </p>
                <p className="mt-1 text-2xl font-semibold tabular-nums text-tinta">{t.importe}</p>
                <p className="mt-1 text-xs text-piedra-500">{t.detalle}</p>
                <Variacion c={t.comparacion} />
              </div>
            ))}
      </div>
    </section>
  )
}

/* ─── La plata en la calle ─── */

function Deuda() {
  const { data, isPending, isError } = useQuery({
    queryKey: ['deuda-clientes', 'veterinaria'],
    queryFn: deudaSinMayoristas,
  })
  const orden = useOrden('reporte-deuda', data, {
    cliente: (f) => f.nombre,
    debe: (f) => f.saldo,
    vencido: (f) => f.vencido_30 + f.vencido_60 + f.vencido_mas_60,
    atraso: (f) => diasDeAtraso(f.vencimiento_mas_antiguo),
    telefono: (f) => f.telefono,
  })
  const enPantalla = usePaginaEnPantalla('reporte-deuda', orden.filas, [orden.orden])

  if (isError) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-500 ring-1 ring-borde">
        No se pudo traer la cuenta corriente: hace falta conexión con el servidor.
      </p>
    )
  }

  if (isPending) {
    return (
      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-tinta">Cuenta corriente</h2>
        <p className="text-sm text-piedra-400">Buscando…</p>
      </section>
    )
  }

  const t = totalesDeDeuda(data)

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 className="text-sm font-semibold text-tinta">Cuenta corriente</h2>
        <span className="text-xs text-piedra-400">Los pagos ya están descontados</span>
      </div>

      {data.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-600`}>
          Nadie debe nada en cuenta corriente.
        </p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Dato titulo="En la calle" valor={moneda.format(t.total)} detalle={
              t.clientes === 1 ? '1 cliente' : `${numero.format(t.clientes)} clientes`
            } />
            <Dato titulo="Vencido" valor={moneda.format(t.vencido)}
              detalle="fuera de término"
              tono={t.vencido > 0 ? 'alerta' : 'neutro'} />
            <Dato titulo="Por vencer" valor={moneda.format(t.porVencer)} detalle="todavía en fecha" />
            <Dato titulo="Pasaron su límite" valor={numero.format(t.excedidos)}
              detalle={t.excedidos === 1 ? 'cliente' : 'clientes'}
              tono={t.excedidos > 0 ? 'alerta' : 'neutro'} />
          </div>

          <div className={`${tarjeta} overflow-hidden`}>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                {/*
                  En el teléfono: cliente, vencido y teléfono. Es lo que hace
                  falta para llamar a quien debe, que es para lo que se mira
                  esta tabla desde el celular. El resto aparece desde tablet.
                */}
                <thead>
                  <tr className="border-b border-borde text-left text-xs text-piedra-500">
                    <EncabezadoOrdenable columna="cliente" orden={orden} className="px-4 py-2.5 font-medium">Cliente</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="debe" orden={orden} derecha className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Debe</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="vencido" orden={orden} derecha className="px-4 py-2.5 text-right font-medium">Vencido</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="atraso" orden={orden} derecha className="hidden px-4 py-2.5 text-right font-medium sm:table-cell">Atraso</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="telefono" orden={orden} className="px-4 py-2.5 font-medium">Teléfono</EncabezadoOrdenable>
                    <th className="hidden px-4 py-2.5 sm:table-cell" />
                  </tr>
                </thead>
                <tbody>
                  {enPantalla.filas.map((f) => (
                    <Fila key={f.cliente_id} f={f} />
                  ))}
                </tbody>
              </table>
              <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
            </div>
          </div>
        </>
      )}
    </section>
  )
}

function Fila({ f }: { f: DeudaDeCliente }) {
  const vencido = f.vencido_30 + f.vencido_60 + f.vencido_mas_60
  const atraso = diasDeAtraso(f.vencimiento_mas_antiguo)
  const u = urgencia(f)
  const excedido = f.limite_credito > 0 && f.saldo > f.limite_credito

  return (
    <tr className="border-b border-borde last:border-0">
      <td className="px-4 py-2.5">
        <Link to="/clientes" className="text-tinta hover:text-marca-700 hover:underline">
          {f.nombre}
        </Link>
        {excedido && (
          <span className="ml-2 rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-amber-200">
            pasó su límite
          </span>
        )}
      </td>
      <td className="hidden px-4 py-2.5 text-right tabular-nums text-tinta sm:table-cell">{moneda.format(f.saldo)}</td>
      <td
        className={`px-4 py-2.5 text-right tabular-nums ${
          u === 'grave' ? 'font-medium text-red-700' : u === 'vencido' ? 'text-amber-700' : 'text-piedra-400'
        }`}
      >
        {vencido > 0 ? moneda.format(vencido) : '—'}
      </td>
      <td className="hidden px-4 py-2.5 text-right tabular-nums text-piedra-600 sm:table-cell">
        {atraso === null ? '—' : atraso === 1 ? '1 día' : `${numero.format(atraso)} días`}
      </td>
      <td className="px-4 py-2.5 text-piedra-500">
        {/* Un enlace de teléfono: desde el celular, tocarlo ya llama. */}
        {f.telefono ? (
          <a href={`tel:${f.telefono.replace(/[^\d+]/g, '')}`} className="whitespace-nowrap hover:text-marca-700 hover:underline">
            {f.telefono}
          </a>
        ) : (
          '—'
        )}
      </td>
      {/*
        El resumen, a un clic de la fila. Es el uso que describió Lucas:
        a fin de mes mira quién no pagó y le manda el resumen, así que el
        camino corto sale de esta tabla y no de buscar al cliente.
      */}
      <td className="hidden px-4 py-2.5 text-right sm:table-cell">
        <Link
          to={`/cuenta-corriente/${f.cliente_id}`}
          className="text-xs font-medium text-marca-700 hover:underline"
        >
          Resumen
        </Link>
      </td>
    </tr>
  )
}

function Dato({
  titulo,
  valor,
  detalle,
  tono = 'neutro',
}: {
  titulo: string
  valor: string
  detalle: string
  tono?: 'neutro' | 'alerta'
}) {
  return (
    <div className={`${tarjeta} p-5`}>
      <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{titulo}</p>
      <p
        className={`mt-1 text-xl font-semibold tabular-nums ${
          tono === 'alerta' ? 'text-amber-600' : 'text-tinta'
        }`}
      >
        {valor}
      </p>
      <p className="mt-1 text-xs text-piedra-500">{detalle}</p>
    </div>
  )
}

/*
  Lo que ya tiene su pantalla.

  Está acá porque alguien que entra a "Reportes" viene buscando esto
  también, y el camino más corto es decirle dónde está en vez de
  copiarle una tabla que va a envejecer distinto que la original.
*/
function Enlaces() {
  const { tienePermiso } = useAuth()

  const destinos = [
    {
      a: '/stock',
      permiso: 'stock.ver',
      titulo: 'Stock bajo y crítico',
      detalle: 'El listado completo, con sus filtros, está en Stock.',
    },
    {
      a: '/facturacion',
      permiso: 'facturacion.ver',
      titulo: 'Estado de la facturación',
      detalle: 'Pendientes, rechazados y contingencia, en Facturación.',
    },
  ].filter((d) => tienePermiso(d.permiso))

  if (destinos.length === 0) return null

  return (
    <section className="space-y-3">
      <h2 className="text-sm font-semibold text-tinta">Lo demás, en su pantalla</h2>
      <div className="grid gap-4 sm:grid-cols-2">
        {destinos.map((d) => (
          <Link
            key={d.a}
            to={d.a}
            className={`${tarjeta} block p-4 transition-colors hover:bg-marca-50`}
          >
            <p className="text-sm font-medium text-tinta">{d.titulo}</p>
            <p className="mt-0.5 text-xs text-piedra-500">{d.detalle}</p>
          </Link>
        ))}
      </div>
    </section>
  )
}
