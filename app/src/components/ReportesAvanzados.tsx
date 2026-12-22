import { usePeriodo, type PeriodoElegido } from '@/lib/usePeriodo'
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { hoyEnObera, sumarDias } from '@/lib/api/cheques'
import { comparar, type Comparacion } from '@/lib/api/metricas'
import {
  anteriorCompleto,
  barrasDeVentas,
  clientesQueNoVuelven,
  DIAS_SIN_AGRUPAR,
  CORTES_DE_MARGEN,
  CRITERIO_NO_VUELVE,
  hayHistoriaSuficiente,
  noVuelvenAListado,
  obtenerFrecuenciaDeClientes,
  obtenerVentasPorDia,
  CORTES_DE_STOCK,
  DIAS_DE_RITMO,
  DIAS_PARADA,
  PERIODOS,
  PLAZOS_DE_STOCK,
  duracionAListado,
  duracionDelStock,
  fechaCorta,
  margen,
  loQueMasPesa,
  resumenDePeso,
  stockDeHoy,
  pesoAListado,
  obtenerProductosJuntos,
  paresQueVanJuntos,
  juntosAListado,
  obtenerVentasPorHora,
  mapaDelLocal,
  mapaAListado,
  type CanalDeHora,
  type MedidaDeHora,
  obtenerMediosDePago,
  resumenDeMedios,
  filasDeMedios,
  mediosAListado,
  obtenerDatosDeReposicion,
  stockParaReponer,
  GRUPOS_DE_PESO,
  CORTES_DE_PESO,
  type GrupoDePeso,
  type ProductoConPeso,
  sinCostoAListado,
  sinCostoHoy,
  vendidosSinCosto,
  type LineaVendida,
  margenAListado,
  masVendidos,
  mercaderiaParada,
  obtenerMercaderia,
  obtenerRubros,
  obtenerVentas,
  paradaAListado,
  rangoDe,
  periodoAnterior,
  rubrosAListado,
  stockAListado,
  totalDelPeriodo,
  totalesParada,
  valorDelStock,
  valorPor,
  ventasPorCanal,
  ventasPorRubro,
  type CorteDeMargen,
  type CorteDeStock,
  type DuracionDeStock,
  type Mercaderia,
  type Periodo,
  type BarraDeVentas,
  type ClienteQueNoVuelve,
  type VentasDeCanal,
  type VentasDelPeriodo as VentasTraidas,
  type Parte,
  CANALES_DE,
  listadoDeLaParte,
  sufijo,
  ventasDeLaParte,
} from '@/lib/api/reportes'
import { useAuth } from '@/auth/AuthProvider'
import Variacion from '@/components/Variacion'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import Paginador from '@/components/Paginador'
import { useOrden } from '@/lib/useOrden'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import { bajarListado } from '@/lib/importacion/exportar'
import { enCastellano } from '@/lib/errores'
import { moneda, numero } from '@/lib/tipos'
import { botonChico, campoDeFiltro, tarjeta } from '@/estilos'

/*
  ─────────────────────────────────────────────────────────────
  Las dos pestañas nuevas de Reportes: la mercadería y las ventas

  Los cálculos están en `lib/api/reportes.ts`, con sus pruebas. Acá sólo
  se muestran, y cada tabla se baja en Excel con todas sus filas: en la
  pantalla se ven las primeras, que son las que importan para decidir.

  En el teléfono cada tabla deja el nombre y el importe que manda; el
  resto aparece desde tablet. Nada se desplaza hacia el costado.
  ─────────────────────────────────────────────────────────────
*/

const FILAS_EN_PANTALLA = 30

/* ═══════════════════════ La mercadería ═══════════════════════ */

export function ReporteMercaderia() {
  const datos = useQuery({ queryKey: ['reporte-mercaderia'], queryFn: obtenerMercaderia })
  const rubros = useQuery({ queryKey: ['reporte-rubros'], queryFn: obtenerRubros, staleTime: Infinity })
  const [corte, setCorte] = useState<CorteDeStock>('categoria')
  const [dias, setDias] = useState<number>(90)

  if (datos.isPending) return <p className="text-sm text-piedra-400">Buscando…</p>
  if (datos.isError) return <NoSePudo e={datos.error} que="la mercadería" />

  const m = datos.data
  const v = valorDelStock(m.productos)
  const filas = valorPor(m.productos, corte, rubros.data ?? [])
  const parada = mercaderiaParada(m, dias)
  const tp = totalesParada(parada)
  const depositos = m.depositos.filter((d) => d.unidades > 0)
  const hoy = m.hoy

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <Encabezado
          titulo="Lo que vale la mercadería"
          detalle="El stock de hoy, a costo y a precio de lista"
          bajar={() => bajarListado(`valor-del-stock-${hoy}.xlsx`, stockAListado(m.productos, rubros.data ?? []))}
        />

        {v.sin_costo > 0 && (
          <Aviso>
            {v.sin_costo === v.productos
              ? `Ninguno de los ${numero.format(v.productos)} productos con stock tiene costo cargado: por ahora sólo se puede mostrar el valor a precio de venta.`
              : `${numero.format(v.sin_costo)} de los ${numero.format(v.productos)} productos con stock no tienen costo cargado. El valor a costo y la ganancia cuentan sólo los otros ${numero.format(v.productos - v.sin_costo)}.`}{' '}
            El costo se carga en la ficha del producto, con la planilla o al recibir mercadería.
          </Aviso>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Dato titulo="A precio de venta" valor={moneda.format(v.valor_venta)}
            detalle={v.sin_precio > 0 ? `${numero.format(v.sin_precio)} sin precio` : 'todo con precio'} />
          <Dato titulo="A costo" valor={v.valor_costo > 0 ? moneda.format(v.valor_costo) : '—'}
            detalle={`de ${numero.format(v.productos - v.sin_costo)} con costo`} />
          <Dato titulo="Ganancia en el estante" valor={v.valor_costo > 0 ? moneda.format(v.ganancia) : '—'}
            detalle="si se vende todo a precio de lista" />
          <Dato titulo="Productos con stock" valor={numero.format(v.productos)}
            detalle={v.negativos > 0 ? `${numero.format(v.negativos)} en negativo, no suman` : `${numero.format(v.unidades)} unidades`}
            alerta={v.negativos > 0} />
        </div>

        {depositos.length > 1 && (
          <div className="grid gap-3 sm:grid-cols-2">
            {depositos.map((d) => (
              <div key={d.nombre} className={`${tarjeta} flex items-baseline justify-between gap-3 px-4 py-3`}>
                <span className="min-w-0 truncate text-sm text-tinta">{d.nombre}</span>
                <span className="text-sm font-medium tabular-nums text-tinta">{moneda.format(d.valor_venta)}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 text-sm text-piedra-600">
          <span>Por</span>
          <select value={corte} onChange={(e) => setCorte(e.target.value as CorteDeStock)} className={campoDeFiltro}>
            {(Object.keys(CORTES_DE_STOCK) as CorteDeStock[]).map((c) => (
              <option key={c} value={c}>{CORTES_DE_STOCK[c].toLowerCase()}</option>
            ))}
          </select>
        </div>

        <Tabla
          vacia="No hay productos con stock."
          columnas={[
            { titulo: CORTES_DE_STOCK[corte] },
            { titulo: 'Productos', derecha: true, solo: 'sm' },
            { titulo: 'A costo', derecha: true, solo: 'sm' },
            { titulo: 'A precio', derecha: true },
          ]}
          filas={filas.slice(0, FILAS_EN_PANTALLA).map((f) => ({
            clave: f.nombre,
            celdas: [
              <span className="break-words">{f.nombre}</span>,
              numero.format(f.productos),
              f.valor_costo > 0 ? moneda.format(f.valor_costo) : '—',
              moneda.format(f.valor_venta),
            ],
          }))}
          resto={filas.length - FILAS_EN_PANTALLA}
        />
      </section>

      <CuantoDuraElStock m={m} />

      <section className="space-y-3">
        <Encabezado
          titulo="Mercadería parada"
          detalle="Con stock y sin ventas ni compras en los últimos días"
          bajar={() => bajarListado(`mercaderia-parada-${dias}-dias-${hoy}.xlsx`, paradaAListado(parada, dias))}
        />

        <Pildoras
          opciones={DIAS_PARADA.map((d) => [d, `${d} días o más`] as const)}
          elegida={dias}
          elegir={setDias}
        />

        {m.primera_venta && (
          <p className="text-xs text-piedra-500">
            Las ventas se cuentan desde el {fechaCorta(m.primera_venta)}, cuando empezó a usarse el sistema.
          </p>
        )}

        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Dato titulo="Productos" valor={numero.format(tp.productos)} detalle={`quietos hace ${dias} días o más`} />
          <Dato titulo="A precio de venta" valor={moneda.format(tp.a_precio)} detalle="lo que valen vendidos" />
          <Dato titulo="A costo" valor={tp.a_costo > 0 ? moneda.format(tp.a_costo) : '—'} detalle="la plata que está quieta" />
        </div>

        <Tabla
          vacia={`Nada lleva ${dias} días sin moverse.`}
          columnas={[
            { titulo: 'Producto' },
            { titulo: 'Cantidad', derecha: true, solo: 'sm' },
            { titulo: 'Última venta', solo: 'sm' },
            { titulo: 'Días', derecha: true },
            { titulo: 'Valor', derecha: true },
          ]}
          filas={parada.slice(0, FILAS_EN_PANTALLA).map((p) => ({
            clave: p.id,
            celdas: [
              <span className="break-words">
                {p.nombre}
                <span className="block text-xs text-piedra-400">{p.codigo}</span>
              </span>,
              numero.format(p.cantidad),
              p.ultima_venta ? fechaCorta(p.ultima_venta) : 'sin ventas',
              numero.format(p.dias),
              <span title={p.a_costo ? 'A costo' : 'A precio de venta: no tiene costo'}>
                {moneda.format(p.valor)}
                {!p.a_costo && <span className="block text-xs text-piedra-400">a precio</span>}
              </span>,
            ],
          }))}
          resto={parada.length - FILAS_EN_PANTALLA}
        />
      </section>
    </div>
  )
}

/* ─── Cuánto dura el stock ─── */

type Plazo = (typeof PLAZOS_DE_STOCK)[number] | 'todos'

/*
  Para cuántos días alcanza lo que hay, al ritmo de venta de los últimos
  60 días (pedido del 21/12). Primero lo que ya se terminó y lo que se
  termina antes: es la lista para armar el pedido al proveedor.
*/
function CuantoDuraElStock({ m }: { m: Mercaderia }) {
  const desde = sumarDias(m.hoy, -(DIAS_DE_RITMO - 1))
  const ventas = useQuery({
    queryKey: ['reporte-ventas', desde, m.hoy],
    queryFn: () => obtenerVentas(desde, m.hoy),
  })
  const [plazo, setPlazo] = useState<Plazo>(15)

  const { filas: todas, dias } = useMemo(
    () => (ventas.data ? duracionDelStock(m, ventas.data.lineas) : { filas: [] as DuracionDeStock[], dias: DIAS_DE_RITMO }),
    [m, ventas.data],
  )
  // Se filtra por los días enteros, que son los que se leen en la tabla.
  const filas = useMemo(
    () => (plazo === 'todos' ? todas : todas.filter((f) => Math.floor(f.alcanza) <= plazo)),
    [todas, plazo],
  )
  const agotados = todas.filter((f) => f.alcanza === 0).length

  const orden = useOrden('reporte-duracion-stock', filas, {
    producto: (f) => f.nombre,
    stock: (f) => f.cantidad,
    por_dia: (f) => f.por_dia,
    alcanza: (f) => f.alcanza,
  })
  const enPantalla = usePaginaEnPantalla('reporte-duracion-stock', orden.filas, [plazo, orden.orden])

  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Cuánto dura el stock"
        detalle={`Para cuántos días alcanza, al ritmo de venta de los últimos ${dias} días. Cuenta todo lo que sale, también lo del mayorista.`}
        bajar={ventas.isSuccess ? () => bajarListado(`duracion-del-stock-${m.hoy}.xlsx`, duracionAListado(filas, dias)) : undefined}
      />

      <Pildoras
        opciones={[
          ...PLAZOS_DE_STOCK.map((d) => [d, `${d} días o menos`] as const),
          ['todos', 'Todos'] as const,
        ]}
        elegida={plazo}
        elegir={setPlazo}
      />

      {ventas.isPending ? (
        <p className="text-sm text-piedra-400">Buscando…</p>
      ) : ventas.isError ? (
        <NoSePudo e={ventas.error} que="las ventas" />
      ) : (
        <>
          {dias < DIAS_DE_RITMO && m.primera_venta && (
            <p className="text-xs text-piedra-500">
              Todavía no hay {DIAS_DE_RITMO} días de ventas: el ritmo se mide desde el {fechaCorta(m.primera_venta)}.
            </p>
          )}
          {agotados > 0 && (
            <Aviso>
              {agotados === 1
                ? '1 producto que se venía vendiendo ya no tiene stock.'
                : `${numero.format(agotados)} productos que se venían vendiendo ya no tienen stock.`}
            </Aviso>
          )}
          {filas.length === 0 ? (
            <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>
              {plazo === 'todos' ? 'No hubo ventas en estos días.' : `Nada se termina en ${plazo} días o menos.`}
            </p>
          ) : (
            <div className={`${tarjeta} overflow-hidden`}>
              <table className="w-full table-auto text-sm">
                <thead>
                  <tr className="border-b border-borde text-left text-xs text-piedra-500">
                    <EncabezadoOrdenable columna="producto" orden={orden} className="w-full px-3 py-2.5 font-medium sm:px-4">Producto</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="stock" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Stock</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="por_dia" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Por día</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="alcanza" orden={orden} derecha className="px-3 py-2.5 text-right font-medium whitespace-nowrap sm:px-4">Alcanza</EncabezadoOrdenable>
                  </tr>
                </thead>
                <tbody>
                  {enPantalla.filas.map((f) => (
                    <tr key={f.id} className="border-b border-borde last:border-0 align-top">
                      <td className="w-full min-w-0 px-3 py-2.5 text-tinta sm:px-4">
                        <span className="break-words">
                          {f.nombre}
                          <span className="block text-xs text-piedra-400">{f.codigo}</span>
                          {/* En el teléfono no entran las columnas: van debajo del nombre. */}
                          <span className="block text-xs text-piedra-500 sm:hidden">
                            Stock {numero.format(f.cantidad)} · {numero.format(Math.round(f.por_dia * 10) / 10)} por día
                          </span>
                        </span>
                      </td>
                      <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                        {numero.format(f.cantidad)}
                      </td>
                      <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                        {numero.format(Math.round(f.por_dia * 10) / 10)}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums sm:px-4">
                        <Alcanza dias={f.alcanza} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
            </div>
          )}
        </>
      )}
    </section>
  )
}

function Alcanza({ dias }: { dias: number }) {
  if (dias === 0) return <span className="font-medium text-red-700">Sin stock</span>
  if (dias < 1) return <span className="font-medium text-amber-700">menos de 1 día</span>
  const d = Math.floor(dias)
  return <span className={d <= 7 ? 'font-medium text-amber-700' : 'text-piedra-700'}>{d === 1 ? '1 día' : `${numero.format(d)} días`}</span>
}

/* ═══════════════════════ Las ventas ═══════════════════════ */

export function ReporteVentas({ parte, compartido }: { parte: Parte; compartido?: PeriodoElegido }) {
  const hoy = hoyEnObera()
  const suelto = usePeriodo()
  const { periodo, setPeriodo, propio, setPropio } = compartido ?? suelto
  const [corte, setCorte] = useState<CorteDeMargen>('producto')

  const { desde, hasta } = periodo === 'otro' ? propio : rangoDe(periodo, hoy)
  const valido = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde <= hasta

  const datos = useQuery({
    queryKey: ['reporte-ventas', desde, hasta],
    queryFn: () => obtenerVentas(desde, hasta),
    enabled: valido,
  })
  // La consulta trae los tres canales; se queda con los de esta parte.
  const propias = useMemo(() => (datos.data ? ventasDeLaParte(datos.data, parte) : null), [datos.data, parte])

  // El período contra el que se compara, y desde cuándo hay ventas en el
  // sistema (sale de la mercadería, que ya se pide en la otra pestaña).
  const anterior = valido ? periodoAnterior(desde, hasta) : null
  const mercaderia = useQuery({ queryKey: ['reporte-mercaderia'], queryFn: obtenerMercaderia })
  const completo = anterior !== null && mercaderia.isSuccess && anteriorCompleto(anterior, mercaderia.data.primera_venta)
  const datosAnteriores = useQuery({
    queryKey: ['reporte-ventas', anterior?.desde, anterior?.hasta],
    queryFn: () => obtenerVentas(anterior!.desde, anterior!.hasta),
    enabled: completo,
  })
  const contra: Contra | null = !anterior
    ? null
    : mercaderia.isError || datosAnteriores.isError
      ? { estado: 'error', ...anterior }
      : !mercaderia.isSuccess
        ? null
        : !completo
      ? { estado: 'antes_del_sistema', ...anterior }
      : datosAnteriores.isSuccess
        ? { estado: 'listo', ...anterior, canales: ventasDeLaParte(datosAnteriores.data, parte).canales }
        : null

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          {(Object.keys(PERIODOS) as Periodo[]).map((p) => (
            <Pildora key={p} activa={periodo === p} onClick={() => setPeriodo(p)}>{PERIODOS[p]}</Pildora>
          ))}
          <Pildora
            activa={periodo === 'otro'}
            onClick={() => {
              setPropio({ desde, hasta })
              setPeriodo('otro')
            }}
          >
            Otras fechas
          </Pildora>
        </div>
        {periodo === 'otro' && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-piedra-600">
            <span>Del</span>
            <input type="date" value={propio.desde} onChange={(e) => setPropio({ ...propio, desde: e.target.value })} className={campoDeFiltro} />
            <span>al</span>
            <input type="date" value={propio.hasta} onChange={(e) => setPropio({ ...propio, hasta: e.target.value })} className={campoDeFiltro} />
            {!valido && <span className="text-xs text-red-700">La primera fecha va antes que la segunda.</span>}
          </div>
        )}
        {valido && (
          <p className="text-xs text-piedra-500">
            Del {fechaCorta(desde)} al {fechaCorta(hasta)}.{' '}
            {parte === 'mayorista'
              ? 'Pedidos facturados, con las devoluciones ya restadas. Cuánto de eso ya se cobró está en Resumen.'
              : 'Ventas cobradas, con las devoluciones ya restadas.'}
            {anterior && contra?.estado === 'listo' && (
              <> Comparado con el {fechaCorta(anterior.desde)} al {fechaCorta(anterior.hasta)}.</>
            )}
            {contra?.estado === 'antes_del_sistema' && (
              <> No se compara con el período anterior: es de antes de que se usara el sistema.</>
            )}
            {contra?.estado === 'error' && <> No se pudo traer el período anterior para comparar.</>}
          </p>
        )}
      </div>

      {!valido ? null : datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} que="las ventas" />
      ) : propias && (
        <VentasDelPeriodo parte={parte} datos={propias} contra={contra} desde={desde} hasta={hasta} corte={corte} setCorte={setCorte} />
      )}
    </div>
  )
}

/*
  Contra qué se comparan los números del período. Mientras llega, `null`
  y no se muestra nada debajo de los importes. Si el período anterior es
  de antes de que se usara el sistema, no se compara: se dice por qué.
*/
type Contra =
  | { estado: 'listo'; desde: string; hasta: string; canales: VentasDeCanal[] }
  | { estado: 'antes_del_sistema' | 'error'; desde: string; hasta: string }

/** `null`: todavía no llegó (renglón vacío). `undefined`: no se compara (sin renglón). */
function compararCon(
  contra: Contra | null,
  actual: number | null,
  anterior: (c: VentasDeCanal[]) => number | null,
): Comparacion | null | undefined {
  if (!contra) return null
  if (contra.estado !== 'listo') return undefined
  // Un ticket promedio sin ventas no se compara con nada.
  if (actual === null) return undefined
  const a = anterior(contra.canales)
  if (a === null) return { sentido: 'sin_base', porcentaje: null, texto: 'sin ventas el período anterior' }
  return comparar(actual, a, 'que el período anterior')
}

function VentasDelPeriodo({
  parte,
  datos,
  contra,
  desde,
  hasta,
  corte,
  setCorte,
}: {
  parte: Parte
  datos: VentasTraidas
  contra: Contra | null
  desde: string
  hasta: string
  corte: CorteDeMargen
  setCorte: (c: CorteDeMargen) => void
}) {
  const canales = ventasPorCanal(datos.canales, CANALES_DE[parte])
  const online = canales.find((c) => c.canal === 'online')
  const topOnline = masVendidos(datos.lineas, 'online')
  const rubros = ventasPorRubro(datos.lineas, datos.rubros)
  const sinRubro = rubros.find((r) => r.id === null)
  const totalRubros = rubros.reduce((s, r) => s + r.importe, 0)
  const mg = margen(datos.lineas, corte, datos.rubros)
  const tramo = `${desde}-al-${hasta}`
  const total = totalDelPeriodo(datos.canales)

  return (
    <>
      {/* ─── El total del período, contra el anterior ─── */}
      <section className="space-y-3">
        <Encabezado titulo="Total del período" detalle={parte === 'mayorista' ? 'Los pedidos mayoristas facturados' : 'El local y la tienda online, sin el mayorista'} />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Dato
            titulo="Vendido"
            valor={moneda.format(total.neto)}
            detalle={parte === 'mayorista' ? 'facturado menos devuelto' : 'cobrado menos devuelto'}
            comparacion={compararCon(contra, total.neto, (c) => totalDelPeriodo(c).neto)}
          />
          <Dato
            titulo={parte === 'mayorista' ? 'Pedidos' : 'Ventas'}
            valor={numero.format(total.ventas)}
            detalle={parte === 'mayorista' ? 'facturados' : 'cobradas'}
            comparacion={compararCon(contra, total.ventas, (c) => totalDelPeriodo(c).ventas)}
          />
          <Dato
            titulo="Ticket promedio"
            valor={total.ticket === null ? '—' : moneda.format(total.ticket)}
            detalle={parte === 'mayorista' ? 'por cada pedido' : 'lo que deja cada venta'}
            comparacion={compararCon(contra, total.ticket, (c) => totalDelPeriodo(c).ticket)}
          />
        </div>
        {/* La clave vuelve a cero la barra tocada al cambiar de período. */}
        <GraficoDeVentas key={`${desde}|${hasta}`} desde={desde} hasta={hasta} anterior={contra?.estado === 'listo' ? contra : null} parte={parte} />
      </section>

      {/* ─── Por canal: el local y la tienda online. El mayorista es uno solo. ─── */}
      {canales.length > 1 && <section className="space-y-3">
        <Encabezado titulo="Ventas por canal" detalle="El local y la tienda online" />
        <div className="grid gap-3 sm:grid-cols-2">
          {canales.map((c) => (
            <div key={c.canal} className={`${tarjeta} p-5`}>
              <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{c.nombre}</p>
              <p className="mt-1 text-xl font-semibold tabular-nums text-tinta">{moneda.format(c.neto)}</p>
              <p className="mt-1 text-xs text-piedra-500">
                {c.ventas === 1 ? '1 venta' : `${numero.format(c.ventas)} ventas`}
                {c.ticket !== null && ` · ${moneda.format(c.ticket)} promedio`}
              </p>
              <p className="mt-1 text-xs text-piedra-500">
                {Math.round(c.parte)}% del total
                {c.devuelto > 0 && ` · ${moneda.format(c.devuelto)} devuelto`}
              </p>
              <ComparacionOpcional
                c={compararCon(contra, c.neto, (cs) => {
                  const x = cs.find((y) => y.canal === c.canal)
                  return x ? x.vendido - x.devuelto : 0
                })}
              />
            </div>
          ))}
        </div>

        {online && online.ventas > 0 && (
          <>
            <h3 className="pt-2 text-sm font-medium text-tinta">Lo más vendido online</h3>
            <Tabla
              vacia="Sin ventas online en el período."
              columnas={[
                { titulo: 'Producto' },
                { titulo: 'Cantidad', derecha: true },
                { titulo: 'Vendido', derecha: true },
              ]}
              filas={topOnline.map((p) => ({
                clave: p.producto_id ?? p.descripcion,
                celdas: [<span className="break-words">{p.descripcion}</span>, numero.format(p.cantidad), moneda.format(p.importe)],
              }))}
            />
          </>
        )}
      </section>}

      {/* ─── Por rubro de ARCA ─── */}
      <section className="space-y-3">
        <Encabezado
          titulo="Ventas por rubro de ARCA"
          detalle="Por actividad, como la separa el contador"
          bajar={() => bajarListado(`ventas-por-rubro${sufijo(parte)}-${tramo}.xlsx`, listadoDeLaParte(rubrosAListado(rubros, desde, hasta), parte))}
        />
        {sinRubro && totalRubros > 0 && (
          <Aviso>
            {Math.round((sinRubro.importe / totalRubros) * 100)}% de lo vendido ({moneda.format(sinRubro.importe)}) es de productos
            sin rubro de ARCA cargado. Se carga en la ficha del producto, en Impuestos.
          </Aviso>
        )}
        <Tabla
          vacia="Sin ventas en el período."
          columnas={[
            { titulo: 'Rubro' },
            { titulo: 'Neto sin IVA', derecha: true, solo: 'sm' },
            { titulo: 'Sin factura', derecha: true, solo: 'sm' },
            { titulo: 'Total', derecha: true },
          ]}
          filas={rubros.map((r) => ({
            clave: String(r.id),
            celdas: [
              <span className={`break-words ${r.id === null ? 'text-piedra-500' : ''}`}>{r.descripcion}</span>,
              moneda.format(r.neto),
              r.sin_factura !== 0 ? moneda.format(r.sin_factura) : '—',
              moneda.format(r.importe),
            ],
          }))}
        />
      </section>

      {/* ─── El margen ─── */}
      <section className="space-y-3">
        <Encabezado
          titulo="Margen"
          detalle="Lo vendido menos lo que costaba cada producto el día de la venta"
          bajar={() => bajarListado(`margen-por-${corte}${sufijo(parte)}-${tramo}.xlsx`, listadoDeLaParte(margenAListado(mg, corte, desde, hasta), parte))}
        />

        {mg.cobertura < 100 && (
          <Aviso>
            {mg.cobertura === 0
              ? 'Ninguno de los productos vendidos tenía costo cargado al venderse: todavía no se puede calcular el margen.'
              : `Sólo el ${Math.round(mg.cobertura)}% de lo vendido es de productos que tenían costo cargado al venderse. El margen se calcula sobre esa parte; ${moneda.format(mg.sin_costo)} quedan afuera.`}
            <BajarSinCosto key={`${desde}|${hasta}`} lineas={datos.lineas} desde={desde} hasta={hasta} />
          </Aviso>
        )}

        {mg.filas.length > 0 && (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Dato titulo="Vendido" valor={moneda.format(mg.total.vendido)} detalle="de productos con costo" />
              <Dato titulo="Costo" valor={moneda.format(mg.total.costo)} detalle="al costo del día de la venta" />
              <Dato
                titulo="Margen"
                valor={moneda.format(mg.total.margen)}
                detalle={mg.total.porcentaje === null ? '—' : `${Math.round(mg.total.porcentaje)}% de lo vendido`}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2 text-sm text-piedra-600">
              <span>Por</span>
              <select value={corte} onChange={(e) => setCorte(e.target.value as CorteDeMargen)} className={campoDeFiltro}>
                {(Object.keys(CORTES_DE_MARGEN) as CorteDeMargen[]).map((c) => (
                  <option key={c} value={c}>{CORTES_DE_MARGEN[c].toLowerCase()}</option>
                ))}
              </select>
              <span className="text-xs text-piedra-400">El que más deja, arriba</span>
            </div>

            <Tabla
              vacia=""
              columnas={[
                { titulo: CORTES_DE_MARGEN[corte] },
                { titulo: 'Vendido', derecha: true, solo: 'sm' },
                { titulo: 'Costo', derecha: true, solo: 'sm' },
                { titulo: '%', derecha: true },
                { titulo: 'Margen', derecha: true },
              ]}
              filas={mg.filas.slice(0, FILAS_EN_PANTALLA).map((f) => ({
                clave: f.nombre + (f.codigo ?? ''),
                celdas: [
                  <span className="break-words">{f.nombre}</span>,
                  moneda.format(f.vendido),
                  moneda.format(f.costo),
                  <span className={f.margen < 0 ? 'font-medium text-red-700' : ''}>
                    {f.porcentaje === null ? '—' : `${Math.round(f.porcentaje)}%`}
                  </span>,
                  <span className={f.margen < 0 ? 'font-medium text-red-700' : ''}>{moneda.format(f.margen)}</span>,
                ],
              }))}
              resto={mg.filas.length - FILAS_EN_PANTALLA}
            />
          </>
        )}
      </section>

      <ComoPagan parte={parte} desde={desde} hasta={hasta} />

      <CuandoHayMovimiento parte={parte} desde={desde} hasta={hasta} />

      <LoQueMasPesa parte={parte} lineas={datos.lineas} desde={desde} hasta={hasta} />

      <SeCompranJuntos parte={parte} desde={desde} hasta={hasta} />

      <ClientesQueNoVuelven parte={parte} />
    </>
  )
}

/* ─── Cuándo hay movimiento ─── */

const CANALES_DEL_MAPA = {
  local: { texto: 'El local', canales: ['local'] },
  todos: { texto: 'El local y la tienda online', canales: ['local', 'online'] },
} as const satisfies Record<string, { texto: string; canales: readonly CanalDeHora[] }>
type CanalDelMapa = keyof typeof CANALES_DEL_MAPA

/* Cinco tonos, del más claro al más fuerte, como en «Cuándo vende» del Equipo. Enteros para que Tailwind los vea. */
const TONOS_DEL_MAPA = ['bg-piedra-50', 'bg-marca-100', 'bg-marca-300', 'bg-marca-500', 'bg-marca-700'] as const

/*
  Los días y horarios de más movimiento del local, en promedio por día:
  para saber cuándo hace falta más gente en el mostrador y cuándo hay
  tiempo para reponer o recibir mercadería.
*/
function CuandoHayMovimiento({ parte, desde, hasta }: { parte: Parte; desde: string; hasta: string }) {
  const [canal, setCanal] = useState<CanalDelMapa>('local')
  const [medida, setMedida] = useState<MedidaDeHora>('ventas')
  const datos = useQuery({
    queryKey: ['reporte-ventas-por-hora', desde, hasta],
    queryFn: () => obtenerVentasPorHora(desde, hasta),
  })
  const mayorista = parte === 'mayorista'
  const canales: readonly CanalDeHora[] = mayorista ? CANALES_DE.mayorista : CANALES_DEL_MAPA[canal].canales
  const m = useMemo(
    () => mapaDelLocal(datos.data ?? [], canales, medida, desde, hasta),
    [datos.data, canales, medida, desde, hasta],
  )
  const orden = useOrden(`reporte-cuando-hay-movimiento${sufijo(parte)}`, m.porDia, {
    dia: (d) => d.dia,
    ventas: (d) => d.ventas,
    vendido: (d) => d.vendido,
    ticket: (d) => d.ticket,
  })
  const enPlata = medida === 'vendido'
  const valor = (v: number) => (enPlata ? moneda.format(Math.round(v)) : decimalCorto(v))
  const tono = (v: number) =>
    v <= 0 || m.maximo === 0 ? TONOS_DEL_MAPA[0] : TONOS_DEL_MAPA[Math.min(4, Math.ceil((v / m.maximo) * 4))]
  const franja = (f: { dia: number; hora: number }) => `${NOMBRE_DE_DIA[f.dia - 1]} de ${f.hora} a ${f.hora + 1}`
  const deQue = mayorista ? 'el mayorista' : CANALES_DEL_MAPA[canal].texto.toLowerCase()

  return (
    <section className="space-y-3">
      <Encabezado
        titulo={mayorista ? 'Cuándo se facturan los pedidos' : 'Cuándo hay movimiento'}
        detalle={`Un lunes típico, un martes típico…: el promedio de esos días en el período, por hora${mayorista ? ' en que se facturó cada pedido' : ''}. Más oscuro, más movimiento.`}
        bajar={
          m.dias.length
            ? () => bajarListado(`cuando-hay-movimiento${sufijo(parte)}-${desde}-al-${hasta}.xlsx`, mapaAListado(m, medida, deQue, desde, hasta))
            : undefined
        }
      />
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        {!mayorista && (
          <Pildoras
            opciones={(Object.keys(CANALES_DEL_MAPA) as CanalDelMapa[]).map((c) => [c, CANALES_DEL_MAPA[c].texto] as const)}
            elegida={canal}
            elegir={setCanal}
          />
        )}
        <Pildoras
          opciones={[['ventas', mayorista ? 'Cantidad de pedidos' : 'Cantidad de ventas'], ['vendido', 'Plata'] ] as const}
          elegida={medida}
          elegir={setMedida}
        />
      </div>

      {datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando las ventas por hora…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} que="las ventas por hora" />
      ) : m.dias.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas en el período.</p>
      ) : (
        <>
          <div className={`${tarjeta} space-y-3 p-3 sm:p-4`}>
            <div
              role="img"
              aria-label={m.mejor ? `El momento más fuerte: ${franja(m.mejor)}.` : 'Sin ventas.'}
              className="grid gap-0.5 text-[11px] text-piedra-500 sm:gap-1 sm:text-xs"
              style={{ gridTemplateColumns: `2rem repeat(${m.horas.length}, minmax(0, 1fr))` }}
            >
              <span />
              {m.horas.map((h, i) => (
                <span key={h} className="text-center tabular-nums">{i % 2 === 0 ? h : ''}</span>
              ))}
              {m.dias.map((d) => (
                <FilaDelMapa
                  key={d}
                  nombre={NOMBRE_DE_DIA[d - 1].slice(0, 3)}
                  largo={NOMBRE_DE_DIA[d - 1]}
                  valores={m.valores[d - 1]}
                  horas={m.horas}
                  tono={tono}
                  texto={valor}
                />
              ))}
            </div>
            <p className="flex items-center justify-end gap-1 text-xs text-piedra-500" aria-hidden="true">
              <span>Menos</span>
              {TONOS_DEL_MAPA.map((t) => <span key={t} className={`h-3 w-3 rounded-sm ring-1 ring-borde ${t}`} />)}
              <span>más</span>
            </p>
          </div>
          {m.mejor && (
            <p className="text-xs text-piedra-600">
              El momento más fuerte: <span className="font-medium text-tinta">{franja(m.mejor)}</span> ({valor(m.mejor.valor)}
              {enPlata ? '' : mayorista ? ' pedidos' : ' ventas'} en un día típico).
              {m.tranquila && !mayorista && (
                <>
                  {' '}La hora más tranquila de la semana, dentro del horario en que se vende:{' '}
                  <span className="font-medium text-tinta">de {m.tranquila.hora} a {m.tranquila.hora + 1}</span> ({valor(m.tranquila.valor)}
                  {enPlata ? '' : ' ventas'} por día): buena para reponer o recibir mercadería.
                </>
              )}
            </p>
          )}

          <div className={`${tarjeta} overflow-hidden`}>
            <table className="w-full table-auto text-sm">
              <thead>
                <tr className="border-b border-borde text-left text-xs text-piedra-500">
                  <EncabezadoOrdenable columna="dia" orden={orden} className="w-full px-3 py-2.5 font-medium sm:px-4">Día</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="ventas" orden={orden} derecha className="px-3 py-2.5 text-right font-medium sm:whitespace-nowrap sm:px-4 [&_button]:text-right">{mayorista ? 'Pedidos' : 'Ventas'}, día típico</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="ticket" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">{mayorista ? 'Por pedido' : 'Por venta'}</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="vendido" orden={orden} derecha className="px-3 py-2.5 text-right font-medium sm:whitespace-nowrap sm:px-4 [&_button]:text-right">Vendido, día típico</EncabezadoOrdenable>
                </tr>
              </thead>
              <tbody>
                {orden.filas.map((d) => (
                  <tr key={d.dia} className="border-b border-borde last:border-0 align-top">
                    <td className="w-full px-3 py-2.5 text-tinta sm:px-4">
                      {NOMBRE_DE_DIA[d.dia - 1]}
                      {d.ticket !== null && (
                        <span className="block text-xs text-piedra-500 sm:hidden">{moneda.format(Math.round(d.ticket))} por {mayorista ? 'pedido' : 'venta'}</span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:px-4">{decimalCorto(d.ventas)}</td>
                    <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                      {d.ticket === null ? '—' : moneda.format(Math.round(d.ticket))}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-tinta sm:px-4">{moneda.format(Math.round(d.vendido))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

const NOMBRE_DE_DIA = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo'] as const

/** «12» o «3,5»: un decimal sólo cuando hace falta. */
function decimalCorto(v: number): string {
  return v.toLocaleString('es-AR', { maximumFractionDigits: 1 })
}

function FilaDelMapa({
  nombre,
  largo,
  valores,
  horas,
  tono,
  texto,
}: {
  nombre: string
  largo: string
  valores: number[]
  horas: number[]
  tono: (v: number) => string
  texto: (v: number) => string
}) {
  return (
    <>
      <span className="self-center">{nombre}</span>
      {valores.map((v, i) => (
        <span key={horas[i]} title={`${largo} de ${horas[i]} a ${horas[i] + 1}: ${texto(v)} en un día típico`} className={`h-5 rounded-sm sm:h-6 ${tono(v)}`} />
      ))}
    </>
  )
}

/* ─── Cómo pagan ─── */

/*
  Cuánto entró por cada medio. Lo vendido a cuenta corriente o fiado no
  entró: va aparte, igual que lo que se cobró después con recibo.
*/
function ComoPagan({ parte, desde, hasta }: { parte: Parte; desde: string; hasta: string }) {
  const datos = useQuery({
    queryKey: ['reporte-medios-de-pago', parte, desde, hasta],
    queryFn: () => obtenerMediosDePago(desde, hasta, parte),
  })
  const filas = useMemo(() => (datos.data ? filasDeMedios(datos.data) : []), [datos.data])
  const resumen = datos.data ? resumenDeMedios(datos.data) : null
  const orden = useOrden(`reporte-como-pagan${sufijo(parte)}`, filas, {
    medio: (f) => f.nombre,
    ventas: (f) => f.ventas,
    vendido: (f) => f.importe,
    cobrado: (f) => f.cobrado,
  })
  const mayor = Math.max(0, ...filas.map((f) => f.parte))

  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Cómo pagan"
        detalle="Cuánto entró por cada medio de pago"
        bajar={
          filas.length && datos.data
            ? () => bajarListado(`como-pagan${sufijo(parte)}-${desde}-al-${hasta}.xlsx`, listadoDeLaParte(mediosAListado(filas, datos.data!.devuelto, desde, hasta), parte))
            : undefined
        }
      />
      {datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando los pagos…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} que="los pagos" />
      ) : filas.length === 0 || !resumen ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin pagos en el período.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Dato
              titulo="Entró al vender"
              valor={moneda.format(resumen.entro)}
              detalle={`${porcentajeDe(resumen.entro, resumen.vendido)} de lo vendido`}
            />
            <Dato titulo="Cobrado después" valor={moneda.format(resumen.cobrado)} detalle="lo que entró con recibo" />
            <Dato titulo="Entró en total" valor={moneda.format(resumen.entro + resumen.cobrado)} detalle="al vender más lo cobrado después" />
            <Dato
              titulo="Quedó a cuenta"
              valor={moneda.format(resumen.a_cuenta)}
              detalle={`${porcentajeDe(resumen.a_cuenta, resumen.vendido)} · cuenta corriente y fiado`}
            />
          </div>
          <p className="text-xs text-piedra-500">
            {resumen.a_cuenta >= resumen.cobrado
              ? `Se fió ${moneda.format(resumen.a_cuenta - resumen.cobrado)} más de lo que se cobró de las cuentas.`
              : `Se cobró de las cuentas ${moneda.format(resumen.cobrado - resumen.a_cuenta)} más de lo que se fió.`}{' '}
            Lo cobrado después puede ser de ventas de antes del período. En la tabla, «Vendido» es lo que se pagó con cada medio al
            vender, y «Cobrado después», con qué medio pagaron las cuentas.
            {parte === 'mayorista' && ' Por eso no es lo mismo que lo cobrado del Resumen, que cuenta sólo lo vendido en el período.'}
          </p>
          {(resumen.en_cuotas > 0 || datos.data.devuelto > 0) && (
            <p className="text-xs text-piedra-500">
              {resumen.en_cuotas > 0 &&
                `${resumen.en_cuotas === 1 ? '1 venta pagada' : `${numero.format(resumen.en_cuotas)} ventas pagadas`} en cuotas, por ${moneda.format(resumen.importe_en_cuotas)}. `}
              {datos.data.devuelto > 0 && `Se devolvieron ${moneda.format(datos.data.devuelto)} en el período; no se sabe con qué medio.`}
            </p>
          )}

          <div className={`${tarjeta} overflow-hidden`}>
            <table className="w-full table-auto text-sm">
              <thead>
                <tr className="border-b border-borde text-left text-xs text-piedra-500">
                  <EncabezadoOrdenable columna="medio" orden={orden} className="w-full px-3 py-2.5 font-medium sm:px-4">Medio de pago</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="ventas" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Ventas</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="cobrado" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Cobrado después</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="vendido" orden={orden} derecha className="px-3 py-2.5 text-right font-medium whitespace-nowrap sm:px-4">Vendido</EncabezadoOrdenable>
                </tr>
              </thead>
              <tbody>
                {orden.filas.map((f) => (
                  <tr key={f.id} className="border-b border-borde last:border-0 align-top">
                    <td className="w-full min-w-0 px-3 py-2.5 text-tinta sm:px-4">
                      <span className="break-words">
                        {f.nombre}
                        {f.a_cuenta && <span className="ml-1.5 text-xs text-piedra-400">se cobra después</span>}
                      </span>
                      {/* La barra: su parte de lo vendido, contra el medio más usado. */}
                      <span className="mt-1 block h-1.5 rounded-full bg-piedra-100" aria-hidden>
                        <span
                          className={`block h-1.5 rounded-full ${f.a_cuenta ? 'bg-piedra-300' : 'bg-marca-500'}`}
                          style={{ width: `${mayor > 0 ? (f.parte / mayor) * 100 : 0}%` }}
                        />
                      </span>
                      <span className="mt-0.5 block text-xs text-piedra-500">
                        {porcentajeCorto(f.parte)} de lo vendido
                        <span className="sm:hidden">
                          {f.ventas > 0 && ` · ${f.ventas === 1 ? '1 venta' : `${numero.format(f.ventas)} ventas`}`}
                          {f.cobrado > 0 && ` · ${moneda.format(f.cobrado)} cobrado después`}
                        </span>
                        {f.importe_en_cuotas > 0 && ` · ${moneda.format(f.importe_en_cuotas)} en cuotas`}
                      </span>
                    </td>
                    <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                      {numero.format(f.ventas)}
                    </td>
                    <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                      {f.cobrado > 0 ? moneda.format(f.cobrado) : '—'}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-tinta sm:px-4">{moneda.format(f.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}

/** «62%», sin dividir por cero. */
function porcentajeDe(parte: number, total: number): string {
  return porcentajeCorto(total > 0 ? (parte / total) * 100 : 0)
}

/* ─── Productos que se compran juntos ─── */

/*
  Los pares que salen en la misma venta bastante más que por casualidad:
  sirven para ponerlos cerca en el mostrador, ofrecer el segundo cuando
  llevan el primero, o armar un combo.
*/
function SeCompranJuntos({ parte, desde, hasta }: { parte: Parte; desde: string; hasta: string }) {
  const [busca, setBusca] = useState('')
  const datos = useQuery({
    queryKey: ['reporte-productos-juntos', parte, desde, hasta],
    queryFn: () => obtenerProductosJuntos(desde, hasta, parte),
  })
  const todos = useMemo(() => (datos.data ? paresQueVanJuntos(datos.data) : []), [datos.data])
  const filas = useMemo(() => {
    const b = busca.trim().toLowerCase()
    if (!b) return todos
    return todos.filter((p) =>
      [p.cuando.nombre, p.cuando.codigo, p.tambien.nombre, p.tambien.codigo].some((x) => x?.toLowerCase().includes(b)),
    )
  }, [todos, busca])
  const orden = useOrden(`reporte-se-compran-juntos${sufijo(parte)}`, filas, {
    cuando: (p) => p.cuando.nombre,
    tambien: (p) => p.tambien.nombre,
    juntos: (p) => p.juntos,
    parte: (p) => p.parte,
  })
  const enPantalla = usePaginaEnPantalla(`reporte-se-compran-juntos${sufijo(parte)}`, orden.filas, [busca, orden.orden, desde, hasta])

  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Se compran juntos"
        detalle={`Productos que salen en ${parte === 'mayorista' ? 'el mismo pedido' : 'la misma venta'} bastante más que por casualidad`}
        bajar={todos.length ? () => bajarListado(`se-compran-juntos${sufijo(parte)}-${desde}-al-${hasta}.xlsx`, listadoDeLaParte(juntosAListado(todos, desde, hasta), parte)) : undefined}
      />
      {datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando las ventas…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} que="los productos que se compran juntos" />
      ) : todos.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>
          No hay productos que se lleven juntos 3 veces o más en el período. Probá con un período más largo.
        </p>
      ) : (
        <>
          <p className="text-xs text-piedra-500">
            Sirven para {parte === 'mayorista' ? '' : 'ponerlos cerca, '}ofrecer el segundo cuando llevan el primero, o armar un combo. El primero es el que menos
            se vende de los dos; «También lo llevan»: de cada 10 ventas con el primero, cuántas llevan el segundo.
          </p>
          <input
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Buscar un producto"
            aria-label="Buscar un producto"
            className={`${campoDeFiltro} w-full sm:w-72`}
          />
          {filas.length === 0 ? (
            <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Ningún par con ese producto.</p>
          ) : (
            <div className={`${tarjeta} overflow-hidden`}>
              <table className="w-full table-auto text-sm">
                <thead>
                  <tr className="border-b border-borde text-left text-xs text-piedra-500">
                    <EncabezadoOrdenable columna="cuando" orden={orden} className="w-1/2 px-3 py-2.5 font-medium sm:px-4">Cuando llevan</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="tambien" orden={orden} className="hidden w-1/2 px-3 py-2.5 font-medium sm:table-cell sm:px-4">También llevan</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="juntos" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Veces juntos</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="parte" orden={orden} derecha className="px-3 py-2.5 text-right font-medium whitespace-nowrap sm:px-4">También lo llevan</EncabezadoOrdenable>
                  </tr>
                </thead>
                <tbody>
                  {enPantalla.filas.map((p) => (
                    <tr key={p.clave} className="border-b border-borde last:border-0 align-top">
                      <td className="min-w-0 px-3 py-2.5 text-tinta sm:px-4">
                        <span className="break-words">
                          {p.cuando.nombre}
                          {p.cuando.codigo && <span className="block text-xs text-piedra-400">{p.cuando.codigo}</span>}
                        </span>
                        {/* En el teléfono no entra la otra columna: va debajo. */}
                        <span className="mt-1 block break-words text-xs text-piedra-600 sm:hidden">
                          también: <span className="text-tinta">{p.tambien.nombre}</span> · {numero.format(p.juntos)} veces juntos
                        </span>
                      </td>
                      <td className="hidden min-w-0 px-3 py-2.5 text-tinta sm:table-cell sm:px-4">
                        <span className="break-words">
                          {p.tambien.nombre}
                          {p.tambien.codigo && <span className="block text-xs text-piedra-400">{p.tambien.codigo}</span>}
                        </span>
                      </td>
                      <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                        {numero.format(p.juntos)}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-tinta sm:px-4">
                        {deCada10(p.parte)} de 10
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** «6,5 de 10»: un decimal sólo si hace falta. */
function deCada10(parte: number): string {
  return (Math.round(parte) / 10).toLocaleString('es-AR', { maximumFractionDigits: 1 })
}

/* ─── Lo que más pesa (el 80/20) ─── */

/*
  Pocos productos hacen la mayor parte de lo vendido: ésos no pueden
  faltar. Se cruza con el stock de hoy para avisar si alguno ya no hay.
  Los que casi no se venden son los candidatos a no volver a comprar.
*/
function LoQueMasPesa({ parte, lineas, desde, hasta }: { parte: Parte; lineas: LineaVendida[]; desde: string; hasta: string }) {
  const [grupo, setGrupo] = useState<GrupoDePeso>('mandan')
  // La misma consulta que la pestaña Mercadería: ya suele estar guardada.
  const mercaderia = useQuery({ queryKey: ['reporte-mercaderia'], queryFn: obtenerMercaderia })
  const deHoy = useMemo(() => (mercaderia.data ? stockDeHoy(mercaderia.data) : null), [mercaderia.data])

  const todas = useMemo(() => loQueMasPesa(lineas), [lineas])
  // Los que la mercadería da sin stock: puede ser un suelto o uno dado de baja.
  const sinStock = useMemo(
    () => (deHoy ? todas.filter((f) => (deHoy.get(f.producto_id) ?? 0) <= 0).map((f) => f.producto_id) : []),
    [todas, deHoy],
  )
  const reposicion = useQuery({
    queryKey: ['reporte-reposicion', sinStock],
    queryFn: () => obtenerDatosDeReposicion(sinStock),
    enabled: sinStock.length > 0,
  })
  const stock = useMemo(
    () => (deHoy && (sinStock.length === 0 || reposicion.data) ? stockParaReponer(deHoy, reposicion.data ?? []) : null),
    [deHoy, sinStock, reposicion.data],
  )
  const resumen = useMemo(() => resumenDePeso(todas), [todas])
  const filas = useMemo(() => todas.filter((f) => f.grupo === grupo), [todas, grupo])
  const faltan = stock
    ? todas.filter((f) => {
        const st = stock.get(f.producto_id) ?? 0
        return f.grupo === 'mandan' && st !== 'baja' && st <= 0
      })
    : []
  const numeroDeStock = (f: ProductoConPeso) => {
    const st = stock?.get(f.producto_id) ?? 0
    // Vacío: la tabla lo deja al final en los dos sentidos.
    return st === 'baja' ? null : st
  }

  const orden = useOrden(`reporte-lo-que-mas-pesa${sufijo(parte)}`, filas, {
    producto: (f) => f.nombre,
    vendido: (f) => f.vendido,
    parte: (f) => f.parte,
    stock: numeroDeStock,
  }, [stock])
  const enPantalla = usePaginaEnPantalla(`reporte-lo-que-mas-pesa${sufijo(parte)}`, orden.filas, [grupo, orden.orden, desde, hasta])
  const stockDe = (f: ProductoConPeso) => (stock ? (stock.get(f.producto_id) ?? 0) : null)

  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Lo que más pesa"
        detalle="Los pocos productos que hacen la mayor parte de lo vendido"
        bajar={todas.length ? () => bajarListado(`lo-que-mas-pesa${sufijo(parte)}-${desde}-al-${hasta}.xlsx`, listadoDeLaParte(pesoAListado(todas, stock, desde, hasta), parte)) : undefined}
      />

      {todas.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas de productos en el período.</p>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
            {resumen.map((r) => (
              <Dato
                key={r.grupo}
                titulo={GRUPOS_DE_PESO[r.grupo]}
                valor={r.productos === 1 ? '1 producto' : `${numero.format(r.productos)} productos`}
                detalle={`${Math.round(r.parte)}% de lo vendido`}
              />
            ))}
          </div>
          <p className="text-xs text-piedra-500">
            Los que mandan llegan al {CORTES_DE_PESO.mandan}% de lo vendido y no pueden faltar. Los que casi no se venden suman
            el último {100 - CORTES_DE_PESO.medio}%: son candidatos a no volver a comprar, pero mirá un período largo (3 meses o
            más) y la temporada antes de decidir.
          </p>

          {mercaderia.isPending || reposicion.isLoading ? (
            <p className="text-sm text-piedra-400">Buscando el stock de hoy…</p>
          ) : mercaderia.isError || reposicion.isError ? (
            <NoSePudo e={mercaderia.error ?? reposicion.error} que="el stock de hoy" />
          ) : (
            faltan.length > 0 && (
              <Aviso>
                {faltan.length === 1
                  ? `1 de los que mandan no tiene stock hoy: ${faltan[0].nombre}.`
                  : `${numero.format(faltan.length)} de los que mandan no tienen stock hoy: ${faltan
                      .slice(0, MAXIMO_EN_EL_AVISO)
                      .map((f) => f.nombre)
                      .join(', ')}${
                      faltan.length > MAXIMO_EN_EL_AVISO
                        ? ` y ${numero.format(faltan.length - MAXIMO_EN_EL_AVISO)} más (ordená la tabla por «Stock hoy»)`
                        : ''
                    }.`}
              </Aviso>
            )
          )}

          <Pildoras
            opciones={(Object.keys(GRUPOS_DE_PESO) as GrupoDePeso[]).map((g) => [g, GRUPOS_DE_PESO[g]] as const)}
            elegida={grupo}
            elegir={setGrupo}
          />

          {filas.length === 0 ? (
            <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Ningún producto en este grupo.</p>
          ) : (
            <div className={`${tarjeta} overflow-hidden`}>
              <table className="w-full table-auto text-sm">
                <thead>
                  <tr className="border-b border-borde text-left text-xs text-piedra-500">
                    <EncabezadoOrdenable columna="producto" orden={orden} className="w-full px-3 py-2.5 font-medium sm:px-4">Producto</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="parte" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">% de lo vendido</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="stock" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Stock hoy</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="vendido" orden={orden} derecha className="px-3 py-2.5 text-right font-medium whitespace-nowrap sm:px-4">Vendido</EncabezadoOrdenable>
                  </tr>
                </thead>
                <tbody>
                  {enPantalla.filas.map((f) => {
                    const st = stockDe(f)
                    return (
                      <tr key={f.producto_id} className="border-b border-borde last:border-0 align-top">
                        <td className="w-full min-w-0 px-3 py-2.5 text-tinta sm:px-4">
                          <span className="break-words">
                            {f.nombre}
                            {f.codigo && <span className="block text-xs text-piedra-400">{f.codigo}</span>}
                            {/* En el teléfono no entran las columnas: van debajo del nombre. */}
                            <span className="block text-xs text-piedra-500 sm:hidden">
                              {porcentajeCorto(f.parte)} de lo vendido
                              {st !== null && (
                                <>
                                  {' · '}
                                  {st === 'baja' ? 'dado de baja' : st <= 0 ? <span className="font-medium text-red-700">sin stock</span> : `stock ${numero.format(st)}`}
                                </>
                              )}
                            </span>
                          </span>
                        </td>
                        <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
                          {porcentajeCorto(f.parte)}
                        </td>
                        <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums sm:table-cell sm:px-4">
                          {st === null ? (
                            '—'
                          ) : st === 'baja' ? (
                            <span className="text-piedra-500">Dado de baja</span>
                          ) : st <= 0 ? (
                            <span className="font-medium text-red-700">Sin stock</span>
                          ) : (
                            <span className="text-piedra-700">{numero.format(st)}</span>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:px-4">{moneda.format(f.vendido)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
              <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
            </div>
          )}
        </>
      )}
    </section>
  )
}

/** Más que esto no se lee en un aviso: el resto, ordenando la tabla. */
const MAXIMO_EN_EL_AVISO = 10

/** «12,3%», o «menos de 0,1%» para los que casi no se venden. */
function porcentajeCorto(p: number): string {
  if (p > 0 && p < 0.1) return 'menos de 0,1%'
  return `${(Math.round(p * 10) / 10).toLocaleString('es-AR')}%`
}

/* ─── Las ventas día por día ─── */

const DIAS_DE_LA_SEMANA = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado']

function nombreDeBarra(b: BarraDeVentas): string {
  if (b.desde !== b.hasta) return `Del ${fechaCorta(b.desde).slice(0, 5)} al ${fechaCorta(b.hasta).slice(0, 5)}`
  const d = DIAS_DE_LA_SEMANA[new Date(`${b.desde}T00:00:00Z`).getUTCDay()]
  return `${d[0].toUpperCase()}${d.slice(1)} ${fechaCorta(b.desde).slice(0, 5)}`
}

/*
  Barras con lo vendido cada día (o cada semana, si el período es largo)
  y una línea con el período anterior, alineado día con día. Tocar una
  barra muestra el día y el importe abajo: en el teléfono no hay «pasar
  el mouse por encima».
*/
function GraficoDeVentas({
  parte,
  desde,
  hasta,
  anterior,
}: {
  desde: string
  hasta: string
  anterior: { desde: string; hasta: string } | null
  parte: Parte
}) {
  // La base no arma más de 800 días de a uno (más de dos años).
  const largo = (Date.parse(hasta) - Date.parse(desde)) / 86_400_000
  const actual = useQuery({
    queryKey: ['reporte-ventas-dia', parte, desde, hasta],
    queryFn: () => obtenerVentasPorDia(desde, hasta, parte),
    enabled: largo <= 800,
  })
  const previo = useQuery({
    queryKey: ['reporte-ventas-dia', parte, anterior?.desde, anterior?.hasta],
    queryFn: () => obtenerVentasPorDia(anterior!.desde, anterior!.hasta, parte),
    enabled: anterior !== null,
  })
  const [elegida, setElegida] = useState<number | null>(null)

  const barras = useMemo(() => (actual.data ? barrasDeVentas(actual.data) : []), [actual.data])
  const agrupar = (actual.data?.length ?? 0) > DIAS_SIN_AGRUPAR
  const antes = useMemo(
    () => (anterior && previo.data ? barrasDeVentas(previo.data, agrupar) : []),
    [anterior, previo.data, agrupar],
  )

  if (largo > 800) return <p className="text-xs text-piedra-500">El gráfico se arma para períodos de hasta dos años.</p>
  if (actual.isPending) return <p className="text-sm text-piedra-400">Armando el gráfico…</p>
  if (actual.isError) return <NoSePudo e={actual.error} que="las ventas de cada día" />
  if (barras.length < 2) {
    return <p className="text-xs text-piedra-500">Elegí un período de más de un día para ver el gráfico.</p>
  }

  const ANCHO = 600
  const ALTO = 160
  const tope = Math.max(1, ...barras.map((b) => b.neto), ...antes.map((b) => b.neto))
  const paso = ANCHO / barras.length
  const y = (v: number) => ALTO - (Math.max(0, v) / tope) * (ALTO - 6)
  const linea = antes
    .slice(0, barras.length)
    .map((b, i) => `${(i + 0.5) * paso},${y(b.neto)}`)
    .join(' ')
  const sel = elegida !== null && elegida < barras.length ? barras[elegida] : null
  const porSemana = barras[0].desde !== barras[0].hasta || barras.some((b) => b.desde !== b.hasta)

  return (
    <div className={`${tarjeta} space-y-2 p-4`}>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-piedra-500">
        <span className="inline-flex items-center gap-1.5">
          <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-sm bg-marca-600" />
          {porSemana ? 'Vendido cada 7 días' : 'Vendido cada día'}
        </span>
        {linea && (
          <span className="inline-flex items-center gap-1.5">
            <span aria-hidden className="inline-block h-0.5 w-4 bg-piedra-600" />
            Período anterior
          </span>
        )}
        <span className="ml-auto tabular-nums">Máx. {moneda.format(tope)}</span>
      </div>
      <svg
        viewBox={`0 0 ${ANCHO} ${ALTO}`}
        preserveAspectRatio="none"
        className="h-40 w-full"
        role="img"
        aria-label={`Lo vendido ${porSemana ? 'cada semana' : 'cada día'} del ${fechaCorta(desde)} al ${fechaCorta(hasta)}`}
      >
        {barras.map((b, i) => (
          <g key={b.desde} onClick={() => setElegida(elegida === i ? null : i)} className="cursor-pointer">
            {/* Todo el alto se puede tocar, aunque la barra sea baja. */}
            <rect x={i * paso} y={0} width={paso} height={ALTO} fill="transparent" />
            <rect
              x={i * paso + paso * 0.15}
              y={y(b.neto)}
              width={paso * 0.7}
              height={ALTO - y(b.neto)}
              className={elegida === i ? 'fill-marca-800' : 'fill-marca-600'}
            />
          </g>
        ))}
        {linea && (
          <polyline
            points={linea}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
            className="pointer-events-none text-piedra-600"
          />
        )}
      </svg>
      <div className="flex justify-between text-xs text-piedra-500">
        <span>{fechaCorta(barras[0].desde).slice(0, 5)}</span>
        <span>{fechaCorta(barras.at(-1)!.hasta).slice(0, 5)}</span>
      </div>
      <p className="text-xs text-piedra-600" aria-live="polite">
        {sel ? (
          <>
            <span className="font-medium text-tinta">{nombreDeBarra(sel)}:</span> {moneda.format(sel.neto)} ·{' '}
            {sel.ventas === 1 ? '1 venta' : `${numero.format(sel.ventas)} ventas`}
            {antes[elegida!] && <> · período anterior {moneda.format(antes[elegida!].neto)}</>}
          </>
        ) : (
          `Tocá una barra para ver ${porSemana ? 'esos 7 días' : 'el día'}.`
        )}
      </p>
    </div>
  )
}

/* ─── Los clientes que dejaron de venir ─── */

/*
  La lista para llamarlos (pedido del 21/12). No depende del período de
  arriba: mira toda la historia. Muestra teléfonos, así que además de
  reportes pide ver clientes; sin ese permiso la sección no aparece.
*/
function ClientesQueNoVuelven({ parte }: { parte: Parte }) {
  const { tienePermiso } = useAuth()
  const puede = tienePermiso('clientes.ver')
  const datos = useQuery({ queryKey: ['reporte-clientes-frecuencia', parte], queryFn: () => obtenerFrecuenciaDeClientes(parte), enabled: puede })
  const filas = useMemo(() => (datos.data ? clientesQueNoVuelven(datos.data) : []), [datos.data])
  const orden = useOrden(`reporte-clientes-no-vuelven${sufijo(parte)}`, filas, {
    cliente: (c) => c.nombre,
    ultima: (c) => c.ultima,
    cada: (c) => c.cada,
    sin_venir: (c) => c.sin_venir,
    total: (c) => c.total,
  })
  const enPantalla = usePaginaEnPantalla(`reporte-clientes-no-vuelven${sufijo(parte)}`, orden.filas, [orden.orden])

  if (!puede) return null

  return (
    <section className="space-y-3">
      <Encabezado
        titulo={parte === 'mayorista' ? 'Clientes que dejaron de comprar' : 'Clientes que dejaron de venir'}
        detalle={`Compraron ${CRITERIO_NO_VUELVE.visitas} veces o más y hace rato que no ${parte === 'mayorista' ? 'compran' : 'vuelven'}. Mira todas las ventas, no sólo el período de arriba.`}
        bajar={filas.length > 0 ? () => bajarListado(`clientes-que-dejaron-de-${parte === 'mayorista' ? 'comprar' : 'venir'}${sufijo(parte)}-${datos.data!.hoy}.xlsx`, listadoDeLaParte(noVuelvenAListado(orden.filas), parte)) : undefined}
      />
      {datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} que="los clientes" />
      ) : filas.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>
          {hayHistoriaSuficiente(datos.data)
            ? `Ningún cliente dejó de ${parte === 'mayorista' ? 'comprar' : 'venir'}: todos volvieron dentro de lo que suelen tardar.`
            : `Todavía hay poca historia: las ventas se cargan desde el ${datos.data.primera_venta ? fechaCorta(datos.data.primera_venta) : '—'}. Los clientes empiezan a aparecer cuando pasen unos dos meses.`}
        </p>
      ) : (
        <>
          <p className="text-xs text-piedra-500">
            Aparece quien lleva sin comprar más del doble de lo que suele tardar en volver, y al menos{' '}
            {CRITERIO_NO_VUELVE.minimo} días. El que más compró, arriba.
          </p>
          <div className={`${tarjeta} overflow-hidden`}>
            <table className="w-full table-auto text-sm">
              <thead>
                <tr className="border-b border-borde text-left text-xs text-piedra-500">
                  <EncabezadoOrdenable columna="cliente" orden={orden} className="w-full px-3 py-2.5 font-medium sm:px-4">Cliente</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="ultima" orden={orden} className="hidden px-3 py-2.5 font-medium whitespace-nowrap sm:table-cell sm:px-4">Última compra</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="cada" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap md:table-cell md:px-4">{parte === 'mayorista' ? 'Compraba cada' : 'Venía cada'}</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="sin_venir" orden={orden} derecha className="px-3 py-2.5 text-right font-medium whitespace-nowrap sm:px-4">{parte === 'mayorista' ? 'Sin comprar' : 'Sin venir'}</EncabezadoOrdenable>
                  <EncabezadoOrdenable columna="total" orden={orden} derecha className="hidden px-3 py-2.5 text-right font-medium whitespace-nowrap sm:table-cell sm:px-4">Compró</EncabezadoOrdenable>
                </tr>
              </thead>
              <tbody>
                {enPantalla.filas.map((c) => (
                  <FilaNoVuelve key={c.cliente_id} c={c} rotulo={parte === 'veterinaria'} />
                ))}
              </tbody>
            </table>
            <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
          </div>
        </>
      )}
    </section>
  )
}

function FilaNoVuelve({ c, rotulo }: { c: ClienteQueNoVuelve; rotulo: boolean }) {
  const tel = c.telefono?.trim()
  return (
    <tr className="border-b border-borde last:border-0 align-top">
      <td className="w-full min-w-0 px-3 py-2.5 text-tinta sm:px-4">
        <span className="break-words">
          {c.nombre}
          {rotulo && c.mayorista && <span className="ml-1.5 text-xs text-piedra-500">mayorista</span>}
        </span>
        {/* En el teléfono se toca para llamar; en la PC del mostrador un enlace así no hace nada. */}
        {tel && (
          <>
            <a href={`tel:${tel.replace(/[^\d+]/g, '')}`} className="block text-xs text-marca-700 underline-offset-2 hover:underline sm:hidden">
              {tel}
            </a>
            <span className="hidden text-xs text-piedra-600 select-all sm:block">{tel}</span>
          </>
        )}
        <span className="block text-xs text-piedra-500 sm:hidden">
          Última compra {fechaCorta(c.ultima)} · {rotulo ? 'venía' : 'compraba'} cada {Math.round(c.cada)} días · compró {moneda.format(c.total)}
        </span>
      </td>
      <td className="hidden px-3 py-2.5 whitespace-nowrap text-piedra-700 sm:table-cell sm:px-4">{fechaCorta(c.ultima)}</td>
      <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 md:table-cell md:px-4">
        {Math.round(c.cada)} días
      </td>
      <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums font-medium text-amber-700 sm:px-4">{c.sin_venir} días</td>
      <td className="hidden px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:table-cell sm:px-4">
        {moneda.format(c.total)}
      </td>
    </tr>
  )
}

/* ═══════════════════════ Piezas ═══════════════════════ */

function Encabezado({ titulo, detalle, bajar }: { titulo: string; detalle: string; bajar?: () => Promise<void> }) {
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-tinta">{titulo}</h2>
        <p className="text-xs text-piedra-500">{detalle}</p>
      </div>
      {bajar && (
        <button
          type="button"
          disabled={bajando}
          className={botonChico.secundario}
          onClick={async () => {
            setBajando(true)
            setError(null)
            try {
              await bajar()
            } catch (e) {
              setError(enCastellano(e))
            } finally {
              setBajando(false)
            }
          }}
        >
          {bajando ? 'Preparando…' : 'Bajar en Excel'}
        </button>
      )}
      {error && <p role="alert" className="basis-full text-sm text-red-700">No se pudo armar el Excel: {error}</p>}
    </div>
  )
}

function Dato({
  titulo,
  valor,
  detalle,
  alerta = false,
  comparacion,
}: {
  titulo: string
  valor: string
  detalle: string
  alerta?: boolean
  /** Contra el período anterior. `null` mientras llega; sin dato, no se compara. */
  comparacion?: Comparacion | null
}) {
  return (
    <div className={`${tarjeta} min-w-0 p-4`}>
      <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{titulo}</p>
      {/* En el teléfono, más chico y sin cortar: un importe con «…» no sirve. */}
      <p className="mt-1 text-base font-semibold break-all tabular-nums text-tinta sm:text-xl">{valor}</p>
      <p className={`mt-1 text-xs ${alerta ? 'text-amber-700' : 'text-piedra-500'}`}>{detalle}</p>
      <ComparacionOpcional c={comparacion} />
    </div>
  )
}

/* Mientras llega el período anterior, un renglón vacío del mismo alto: que la tarjeta no salte. */
function ComparacionOpcional({ c }: { c: Comparacion | null | undefined }) {
  if (c === undefined) return null
  return c ? <Variacion c={c} className="mt-1" /> : <p className="mt-1 text-xs">&nbsp;</p>
}

/*
  Los productos vendidos sin costo, del que más vendió al que menos, en una
  planilla que Productos → Importar reconoce sola. Saca los que hoy ya
  tienen costo (se cargó después de vender).
*/
function BajarSinCosto({ lineas, desde, hasta }: { lineas: LineaVendida[]; desde: string; hasta: string }) {
  const [estado, setEstado] = useState<'listo' | 'bajando' | 'nada' | 'error'>('listo')
  const bajar = async () => {
    setEstado('bajando')
    try {
      const filas = await sinCostoHoy(vendidosSinCosto(lineas))
      if (filas.length === 0) {
        setEstado('nada')
        return
      }
      await bajarListado(`productos-sin-costo-${desde}-al-${hasta}.xlsx`, sinCostoAListado(filas, desde, hasta))
      setEstado('listo')
    } catch {
      setEstado('error')
    }
  }
  return (
    <span className="mt-2 block">
      <button
        type="button"
        onClick={bajar}
        disabled={estado === 'bajando'}
        className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-amber-900 ring-1 ring-amber-300 hover:bg-amber-100 disabled:opacity-60"
      >
        {estado === 'bajando' ? 'Armando la planilla…' : 'Bajar los que no tienen costo'}
      </button>
      <span className="mt-1 block text-xs" aria-live="polite">
        {estado === 'nada'
          ? 'Todos los productos vendidos ya tienen costo cargado hoy: el margen se va a completar con las ventas nuevas.'
          : estado === 'error'
            ? 'No se pudo armar la planilla: hace falta conexión con el servidor.'
            : 'El que más vendió, arriba. Completá el costo y subila en Productos → Importar, tildando sólo el costo.'}
      </span>
    </span>
  )
}

function Aviso({ children }: { children: ReactNode }) {
  return (
    <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">{children}</p>
  )
}

function NoSePudo({ e, que }: { e: unknown; que: string }) {
  return (
    <p role="alert" className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
      {enCastellano(e, `No se pudo traer ${que}: hace falta conexión con el servidor.`)}
    </p>
  )
}

function Pildora({ activa, onClick, children }: { activa: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-sm ring-1 ${
        activa ? 'bg-marca-700 text-white ring-marca-700' : 'text-marca-700 ring-borde hover:bg-marca-50'
      }`}
    >
      {children}
    </button>
  )
}

function Pildoras<T extends string | number>({
  opciones,
  elegida,
  elegir,
}: {
  opciones: readonly (readonly [T, string])[]
  elegida: T
  elegir: (v: T) => void
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      {opciones.map(([v, texto]) => (
        <Pildora key={String(v)} activa={v === elegida} onClick={() => elegir(v)}>{texto}</Pildora>
      ))}
    </div>
  )
}

interface ColumnaDeTabla {
  titulo: string
  derecha?: boolean
  /** 'sm': sólo desde tablet. En el teléfono queda lo que manda. */
  solo?: 'sm'
}

function Tabla({
  columnas,
  filas,
  vacia,
  resto = 0,
}: {
  columnas: ColumnaDeTabla[]
  filas: { clave: string; celdas: ReactNode[] }[]
  vacia: string
  resto?: number
}) {
  if (filas.length === 0) {
    return vacia ? <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>{vacia}</p> : null
  }
  const clase = (c: ColumnaDeTabla, i: number) =>
    [
      'px-3 py-2.5 sm:px-4',
      c.derecha ? 'text-right tabular-nums whitespace-nowrap' : '',
      c.solo === 'sm' ? 'hidden sm:table-cell' : '',
      i === 0 ? 'w-full min-w-0' : '',
    ].join(' ')
  return (
    <div className={`${tarjeta} overflow-hidden`}>
      <table className="w-full table-auto text-sm">
        <thead>
          <tr className="border-b border-borde text-left text-xs text-piedra-500">
            {columnas.map((c, i) => (
              <th key={c.titulo + i} className={`${clase(c, i)} font-medium`}>{c.titulo}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {filas.map((f) => (
            <tr key={f.clave} className="border-b border-borde last:border-0 align-top">
              {f.celdas.map((celda, i) => (
                <td key={i} className={`${clase(columnas[i], i)} ${i === 0 ? 'text-tinta' : 'text-piedra-700'}`}>{celda}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {resto > 0 && (
        <p className="border-t border-borde px-4 py-2 text-xs text-piedra-500">
          Y {numero.format(resto)} más en el Excel.
        </p>
      )}
    </div>
  )
}
