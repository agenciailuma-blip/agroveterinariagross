import { usePeriodo, type PeriodoElegido } from '@/lib/usePeriodo'
import { useMemo, useState, type ReactNode } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useSearchParams } from 'react-router-dom'
import { hoyEnObera, sumarDias } from '@/lib/api/cheques'
import { comparar, type Comparacion } from '@/lib/api/metricas'
import { anteriorCompleto, obtenerMercaderia, PERIODOS, periodoAnterior, rangoDe, listadoDeLaParte, sufijo, type Parte, type Periodo } from '@/lib/api/reportes'
import {
  DESDE_EL_PIN,
  DIAS_DE_LA_SEMANA,
  categoriasDe,
  filasDeVendedores,
  mapaDeHoras,
  obtenerEquipo,
  preciosAListado,
  preciosDe,
  productosDe,
  semanasDe,
  tocaAntesDelPin,
  totalesDelEquipo,
  vendedoresAListado,
  vendidoPorClave,
  type EquipoDelPeriodo,
  type FilaDeVendedor,
} from '@/lib/api/equipo'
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
  Reportes → Equipo (pedido del 21/12)

  El lugar para llevar el control del equipo. Hoy tiene una sección,
  Vendedores; las de los otros roles (caja, depósito) se suman a la
  barra de secciones cuando se pidan, sin rearmar la pantalla.

  Los cálculos están en `lib/api/equipo.ts`, con sus pruebas. La ficha
  de un vendedor va en la dirección (`&vendedor=…`) para que volver
  atrás deje en la tabla.
  ─────────────────────────────────────────────────────────────
*/

/** En el mayorista cada venta es un pedido, y así se lo nombra. */
const cosas = (parte: Parte) => (parte === 'mayorista' ? 'pedidos' : 'ventas')

type Seccion = 'vendedores'
const SECCIONES: [Seccion, string][] = [['vendedores', 'Vendedores']]

export function ReporteEquipo({ parte, compartido }: { parte: Parte; compartido?: PeriodoElegido }) {
  const [seccion, setSeccion] = useState<Seccion>('vendedores')
  return (
    <div className="space-y-6">
      {/* Una sola sección por ahora: la barra queda para cuando se sumen las otras. */}
      {SECCIONES.length > 1 && (
        <Pildoras opciones={SECCIONES} elegida={seccion} elegir={setSeccion} />
      )}
      {seccion === 'vendedores' && <Vendedores parte={parte} compartido={compartido} />}
    </div>
  )
}

/* ═══════════════════════ Vendedores ═══════════════════════ */

function Vendedores({ parte, compartido }: { parte: Parte; compartido?: PeriodoElegido }) {
  const hoy = hoyEnObera()
  const [params, setParams] = useSearchParams()
  const suelto = usePeriodo()
  const { periodo, setPeriodo, propio, setPropio } = compartido ?? suelto

  const { desde, hasta } = periodo === 'otro' ? propio : rangoDe(periodo, hoy)
  const valido = /^\d{4}-\d{2}-\d{2}$/.test(desde) && /^\d{4}-\d{2}-\d{2}$/.test(hasta) && desde <= hasta

  const datos = useQuery({
    queryKey: ['reporte-equipo', parte, desde, hasta],
    queryFn: () => obtenerEquipo(desde, hasta, parte),
    enabled: valido,
  })

  // Contra el período anterior, sólo si los dos son de cuando ya se vendía con PIN.
  const anterior = valido ? periodoAnterior(desde, hasta) : null
  // El vendedor de un pedido mayorista sale del pedido, no del PIN: ahí alcanza con que el
  // sistema ya se usara en todo el período anterior, como en la pestaña Ventas.
  const mayorista = parte === 'mayorista'
  const mercaderia = useQuery({ queryKey: ['reporte-mercaderia'], queryFn: obtenerMercaderia, enabled: mayorista })
  const antesDelPin = !mayorista && valido && tocaAntesDelPin(desde)
  const compara =
    anterior !== null &&
    (mayorista
      ? mercaderia.isSuccess && anteriorCompleto(anterior, mercaderia.data.primera_venta)
      : !antesDelPin && !tocaAntesDelPin(anterior.desde))
  const datosAnteriores = useQuery({
    queryKey: ['reporte-equipo', parte, anterior?.desde, anterior?.hasta],
    queryFn: () => obtenerEquipo(anterior!.desde, anterior!.hasta, parte),
    enabled: compara,
  })
  const previo = compara && datosAnteriores.isSuccess ? vendidoPorClave(datosAnteriores.data.vendedores) : null

  const elegido = params.get('vendedor')
  const elegir = (clave: string | null) => {
    const p = new URLSearchParams(params)
    if (clave) p.set('vendedor', clave)
    else p.delete('vendedor')
    setParams(p)
    // La ficha y la tabla empiezan arriba: en el celular, si no, se abren a mitad de camino.
    window.scrollTo({ top: 0 })
  }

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
            <input type="date" aria-label="Desde" value={propio.desde} onChange={(e) => setPropio({ ...propio, desde: e.target.value })} className={campoDeFiltro} />
            <span>al</span>
            <input type="date" aria-label="Hasta" value={propio.hasta} onChange={(e) => setPropio({ ...propio, hasta: e.target.value })} className={campoDeFiltro} />
            {!valido && (
              <span className="text-xs text-red-700">
                {!propio.desde || !propio.hasta ? 'Falta una fecha.' : 'La primera fecha va antes que la segunda.'}
              </span>
            )}
          </div>
        )}
        {valido && (
          <p className="text-xs text-piedra-500">
            Del {fechaCorta(desde)} al {fechaCorta(hasta)}. {parte === 'mayorista' ? 'Pedidos facturados' : 'Ventas cobradas'}, con las devoluciones ya restadas.
            {compara && anterior && !datosAnteriores.isError && <> Comparado con el {fechaCorta(anterior.desde)} al {fechaCorta(anterior.hasta)}.</>}
            {mayorista && anterior && mercaderia.isSuccess && !compara && (
              <> No se compara con el período anterior: es de antes de que se usara el sistema.</>
            )}
            {((compara && datosAnteriores.isError) || (mayorista && mercaderia.isError)) && <> No se pudo traer el período anterior para comparar.</>}
          </p>
        )}
        {antesDelPin && (
          <Aviso>
            Antes del {fechaCorta(DESDE_EL_PIN)} los vendedores no vendían con su PIN y casi todas las ventas quedaban a
            nombre de quien había abierto la PC. Los números de esos días no son de cada uno: por eso no se compara ni se
            dice quién vendió más.
          </Aviso>
        )}
      </div>

      {!valido ? null : datos.isPending ? (
        <p className="text-sm text-piedra-400">Buscando…</p>
      ) : datos.isError ? (
        <NoSePudo e={datos.error} />
      ) : elegido ? (
        <Ficha
          parte={parte}
          clave={elegido}
          datos={datos.data}
          desde={desde}
          hasta={hasta}
          volver={() => elegir(null)}
        />
      ) : (
        <TablaDeVendedores
          parte={parte}
          datos={datos.data}
          previo={previo}
          compara={compara && !datosAnteriores.isError}
          antesDelPin={antesDelPin}
          desde={desde}
          hasta={hasta}
          elegir={elegir}
        />
      )}
    </div>
  )
}

function comparacionDe(f: FilaDeVendedor, previo: Map<string, number> | null, compara: boolean): Comparacion | null | undefined {
  if (!compara || !f.persona) return undefined
  if (!previo) return null
  return comparar(f.vendido, previo.get(f.clave) ?? 0, 'que el período anterior')
}

function TablaDeVendedores({
  parte,
  datos,
  previo,
  compara,
  antesDelPin,
  desde,
  hasta,
  elegir,
}: {
  parte: Parte
  datos: EquipoDelPeriodo
  previo: Map<string, number> | null
  compara: boolean
  antesDelPin: boolean
  desde: string
  hasta: string
  elegir: (clave: string) => void
}) {
  const filas = useMemo(() => filasDeVendedores(datos.vendedores), [datos])
  const t = totalesDelEquipo(filas)
  const orden = useOrden(`reporte-equipo-vendedores${sufijo(parte)}`, filas, {
    nombre: (f) => f.nombre,
    ventas: (f) => f.ventas,
    vendido: (f) => f.vendido,
    parte: (f) => f.parte,
    ticket: (f) => f.ticket,
    productos: (f) => f.productos_por_venta,
    dias: (f) => f.dias,
    por_dia: (f) => f.por_dia,
  })
  const enPantalla = usePaginaEnPantalla(`reporte-equipo-vendedores${sufijo(parte)}`, orden.filas, [desde, hasta, orden.orden])

  if (filas.length === 0) {
    return <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>No hubo {cosas(parte)} en este período.</p>
  }

  const th = 'px-3 py-2.5 font-medium sm:px-4'
  const td = 'px-3 py-2.5 sm:px-4'
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Dato titulo="Vendió el equipo" valor={moneda.format(t.vendido)} detalle={parte === 'mayorista' ? 'Facturado menos devuelto' : 'Cobrado menos devuelto'} />
        <Dato titulo={parte === 'mayorista' ? 'Pedidos' : 'Ventas'} valor={numero.format(t.ventas)} detalle={parte === 'mayorista' ? 'Facturados en el período' : 'Cobradas en el período'} />
        <Dato titulo="Ticket promedio" valor={t.ticket === null ? '—' : moneda.format(t.ticket)} detalle={parte === 'mayorista' ? 'Por cada pedido' : 'Por cada venta'} />
        <Dato
          titulo="Vendió más"
          valor={antesDelPin || !t.primero ? '—' : t.primero.nombre}
          detalle={antesDelPin ? 'No se compara antes del PIN' : t.primero ? `${porcentaje(t.primero.parte)} del total` : 'Nadie vendió'}
          texto
        />
      </div>

      <section className="space-y-3">
        <Encabezado
          titulo="Cada vendedor"
          detalle={`Tocá un nombre para ver su ficha. Las cuentas compartidas y ${parte === 'mayorista' ? 'los pedidos' : 'las ventas'} sin vendedor van en gris y no cuentan para quién vendió más.`}
          bajar={() => bajarListado(`vendedores${sufijo(parte)}-${desde}-al-${hasta}.xlsx`, listadoDeLaParte(vendedoresAListado(orden.filas, desde, hasta), parte))}
        />
        <div className={`${tarjeta} overflow-hidden`}>
          <table className="w-full table-auto text-sm">
            <thead>
              <tr className="border-b border-borde text-left text-xs text-piedra-500">
                <EncabezadoOrdenable columna="nombre" orden={orden} className={`${th} w-full`}>Vendedor</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="ventas" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap sm:table-cell`}>{parte === 'mayorista' ? 'Pedidos' : 'Ventas'}</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="vendido" orden={orden} derecha className={`${th} text-right whitespace-nowrap`}>Vendido</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="parte" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap sm:table-cell`}>Parte</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="ticket" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap md:table-cell`}>Ticket</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="productos" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap xl:table-cell`}>Productos por {parte === 'mayorista' ? 'pedido' : 'venta'}</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="dias" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap xl:table-cell`}>Días</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="por_dia" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap md:table-cell`}>Por día</EncabezadoOrdenable>
              </tr>
            </thead>
            <tbody>
              {enPantalla.filas.map((f) => (
                <tr key={f.clave} className={`border-b border-borde align-top last:border-0 ${f.persona ? '' : 'bg-piedra-50/60'}`}>
                  <td className={`${td} min-w-0`}>
                    <button
                      type="button"
                      onClick={() => elegir(f.clave)}
                      className={`-my-1 py-1 text-left font-medium hover:underline ${f.persona ? 'text-marca-700' : 'text-piedra-500'}`}
                    >
                      {f.nombre}
                    </button>
                    <p className="text-xs text-piedra-400">
                      {f.persona ? f.rol : f.id === null ? (parte === 'mayorista' ? 'Pedidos sin vendedor' : 'Tienda online y otras') : 'Cuenta compartida'}
                      {/* En el teléfono, lo que no entra en columnas va abajo del nombre. */}
                      <span className="sm:hidden">
                        {' '}· {numero.format(f.ventas)} {f.ventas === 1 ? cosas(parte).slice(0, -1) : cosas(parte)} · {porcentaje(f.parte)}
                        {f.ticket !== null && <> · ticket {moneda.format(f.ticket)}</>}
                        {f.por_dia !== null && <> · {moneda.format(f.por_dia)} por día</>}
                      </span>
                    </p>
                  </td>
                  <td className={`${td} hidden text-right tabular-nums text-piedra-700 sm:table-cell`}>{numero.format(f.ventas)}</td>
                  <td className={`${td} text-right whitespace-nowrap tabular-nums text-tinta`}>
                    {moneda.format(f.vendido)}
                    <ComparacionOpcional c={comparacionDe(f, previo, compara)} />
                  </td>
                  <td className={`${td} hidden text-right tabular-nums text-piedra-700 sm:table-cell`}>{porcentaje(f.parte)}</td>
                  <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 md:table-cell`}>{f.ticket === null ? '—' : moneda.format(f.ticket)}</td>
                  <td className={`${td} hidden text-right tabular-nums text-piedra-700 xl:table-cell`}>{f.productos_por_venta === null ? '—' : decimal(f.productos_por_venta)}</td>
                  <td className={`${td} hidden text-right tabular-nums text-piedra-700 xl:table-cell`}>{numero.format(f.dias)}</td>
                  <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 md:table-cell`}>{f.por_dia === null ? '—' : moneda.format(f.por_dia)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
        </div>
      </section>
    </div>
  )
}

/* ═══════════════════════ La ficha de un vendedor ═══════════════════════ */

function Ficha({
  parte,
  clave,
  datos,
  desde,
  hasta,
  volver,
}: {
  parte: Parte
  clave: string
  datos: EquipoDelPeriodo
  desde: string
  hasta: string
  volver: () => void
}) {
  const filas = useMemo(() => filasDeVendedores(datos.vendedores), [datos])
  const f = filas.find((x) => x.clave === clave)
  const personas = useMemo(() => new Set(filas.filter((x) => x.persona).map((x) => x.clave)), [filas])

  if (!f) {
    return (
      <div className="space-y-3">
        <Volver volver={volver} />
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>No vendió nada en este período.</p>
      </div>
    )
  }
  const d = f.datos

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <Volver volver={volver} />
        <h2 className="text-lg font-semibold text-tinta">{f.nombre}</h2>
        <p className="text-xs text-piedra-500">
          {f.persona ? f.rol : f.id === null ? (parte === 'mayorista' ? 'Pedidos sin vendedor' : 'Ventas sin vendedor (tienda online y otras)') : 'Cuenta de una PC compartida'}
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Dato titulo="Vendido" valor={moneda.format(f.vendido)} detalle={`${porcentaje(f.parte)} del equipo`} />
        <Dato titulo={parte === 'mayorista' ? 'Pedidos' : 'Ventas'} valor={numero.format(f.ventas)} detalle={`En ${numero.format(f.dias)} ${f.dias === 1 ? 'día' : 'días'}`} />
        <Dato titulo="Ticket promedio" valor={f.ticket === null ? '—' : moneda.format(f.ticket)} detalle={f.productos_por_venta === null ? '—' : `${decimal(f.productos_por_venta)} productos por ${parte === 'mayorista' ? 'pedido' : 'venta'}`} />
        <Dato titulo="Por día trabajado" valor={f.por_dia === null ? '—' : moneda.format(f.por_dia)} detalle={`Vendido ÷ días con ${cosas(parte)}`} />
      </div>

      <Semanas clave={clave} datos={datos} personas={personas} desde={desde} hasta={hasta} />
      <Horas parte={parte} clave={clave} datos={datos} />
      <QueVende clave={clave} datos={datos} />
      <Margen f={f} />
      <PreciosCambiados parte={parte} f={f} datos={datos} desde={desde} hasta={hasta} />

      <section className="space-y-3">
        <Encabezado titulo="Anuladas, devueltas y sin terminar" detalle="Las anuladas y las sin terminar, por el día en que se cargaron." />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Dato titulo="Anuladas" valor={numero.format(d.anuladas)} detalle={moneda.format(d.anulado)} alerta={d.anuladas > 0} />
          <Dato titulo="Devoluciones" valor={numero.format(d.devoluciones)} detalle={moneda.format(d.devuelto)} />
          <Dato titulo="Sin terminar" valor={numero.format(d.borradores)} detalle={`${moneda.format(d.en_borrador)} que no llegó a la caja`} alerta={d.borradores > 0} />
        </div>
      </section>

      <section className="space-y-3">
        <Encabezado titulo="Clientes" detalle="Sin contar las ventas a Consumidor Final." />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Dato titulo="Clientes distintos" valor={numero.format(d.clientes)} detalle="Con nombre" />
          <Dato
            titulo={parte === 'mayorista' ? 'Pedidos con nombre' : 'Ventas con nombre'}
            valor={numero.format(d.ventas_con_cliente)}
            detalle={d.ventas > 0 ? `${porcentaje((d.ventas_con_cliente / d.ventas) * 100)} de sus ${cosas(parte)}` : '—'}
          />
          <Dato titulo="A cuenta corriente" valor={moneda.format(d.a_cuenta)} detalle={d.cobrado > 0 ? `${porcentaje((d.a_cuenta / d.cobrado) * 100)} de lo ${parte === 'mayorista' ? 'facturado' : 'cobrado'}` : '—'} />
        </div>
      </section>
    </div>
  )
}

function Volver({ volver }: { volver: () => void }) {
  return (
    <button type="button" onClick={volver} className="-my-2 py-2 text-sm font-medium text-marca-700 hover:underline">
      ← Todos los vendedores
    </button>
  )
}

function Semanas({ clave, datos, personas, desde, hasta }: { clave: string; datos: EquipoDelPeriodo; personas: Set<string>; desde: string; hasta: string }) {
  const semanas = semanasDe(clave, datos.semanas, personas)
  const tope = Math.max(1, ...semanas.flatMap((s) => [s.vendido, s.promedio]))
  return (
    <section className="space-y-3">
      <Encabezado titulo="Semana a semana" detalle="La barra es lo que vendió; la rayita, lo que vendió en promedio cada vendedor del equipo." />
      {semanas.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas en el período.</p>
      ) : (
        <div className={`${tarjeta} space-y-3 p-4`}>
          {semanas.map((s) => (
            <div key={s.semana} className="grid grid-cols-[5.5rem_1fr] items-center gap-3 text-sm sm:grid-cols-[7rem_1fr_8rem]">
              <span className="text-xs text-piedra-500">
                Lun {fechaCorta(s.semana).slice(0, 5)}
                {/* Una semana que el período toma por la mitad vende menos sin que nadie haya aflojado. */}
                {(s.semana < desde || sumarDias(s.semana, 6) > hasta) && <span className="block text-[11px] text-piedra-400">(semana parcial)</span>}
              </span>
              <div className="relative h-4 rounded-full bg-piedra-100" aria-hidden="true">
                <div className="h-full rounded-full bg-marca-700" style={{ width: `${(s.vendido / tope) * 100}%` }} />
                <div className="absolute -top-1 h-6 w-0.5 bg-tinta ring-1 ring-white" style={{ left: `${(s.promedio / tope) * 100}%` }} />
              </div>
              <span className="col-start-2 text-right text-xs tabular-nums text-piedra-700 sm:col-start-3 sm:text-sm">
                {moneda.format(s.vendido)}
                <span className="block text-[11px] text-piedra-400">promedio {moneda.format(s.promedio)}</span>
              </span>
            </div>
          ))}
        </div>
      )}
    </section>
  )
}

/* Cinco tonos, del más claro al más fuerte. Escritos enteros para que Tailwind los vea. */
const TONOS = ['bg-piedra-50', 'bg-marca-100', 'bg-marca-300', 'bg-marca-500', 'bg-marca-700'] as const

function Horas({ parte, clave, datos }: { parte: Parte; clave: string; datos: EquipoDelPeriodo }) {
  const m = mapaDeHoras(clave, datos.horas)
  const tono = (v: number) => (v === 0 || m.maximo === 0 ? TONOS[0] : TONOS[Math.min(4, Math.ceil((v / m.maximo) * 4))])
  return (
    <section className="space-y-3">
      <Encabezado titulo="Cuándo vende" detalle={parte === 'mayorista' ? 'Cantidad de pedidos por día de la semana y hora en que se facturaron. Más oscuro, más pedidos.' : 'Cantidad de ventas por día de la semana y hora en que se cargaron. Más oscuro, más ventas.'} />
      {m.horas.length === 0 ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas en el período.</p>
      ) : (
        <div className={`${tarjeta} space-y-3 p-3 sm:p-4`}>
          <div
            role="img"
            aria-label={resumenDeHoras(m, parte)}
            className="grid gap-0.5 text-[11px] text-piedra-500 sm:gap-1 sm:text-xs"
            style={{ gridTemplateColumns: `2rem repeat(${m.horas.length}, minmax(0, 1fr))` }}
          >
            <span />
            {m.horas.map((h, i) => (
              <span key={h} className="text-center tabular-nums">{i % 2 === 0 ? h : ''}</span>
            ))}
            {m.dias.map((dia) => (
              <FilaDeHoras parte={parte} key={dia} dia={dia} valores={m.ventas[dia - 1]} horas={m.horas} tono={tono} />
            ))}
          </div>
          <p className="text-xs text-piedra-600">{resumenDeHoras(m, parte)}</p>
          <p className="flex items-center justify-end gap-1 text-xs text-piedra-500" aria-hidden="true">
            <span>Menos</span>
            {TONOS.map((t) => <span key={t} className={`h-3 w-3 rounded-sm ring-1 ring-borde ${t}`} aria-hidden="true" />)}
            <span>más</span>
          </p>
        </div>
      )}
    </section>
  )
}

/* La franja de más ventas, en palabras: para el celular, donde no se puede pasar el mouse por encima. */
function resumenDeHoras(m: ReturnType<typeof mapaDeHoras>, parte: Parte): string {
  let mejor = { dia: 0, i: 0, v: 0 }
  m.ventas.forEach((fila, d) => fila.forEach((v, i) => { if (v > mejor.v) mejor = { dia: d, i, v } }))
  if (mejor.v === 0) return `Sin ${cosas(parte)} en el período.`
  const h = m.horas[mejor.i]
  return `Donde más vende: ${DIAS_DE_LA_SEMANA[mejor.dia]} de ${h} a ${h + 1} (${mejor.v} ${mejor.v === 1 ? cosas(parte).slice(0, -1) : cosas(parte)}).`
}

function FilaDeHoras({ parte, dia, valores, horas, tono }: { parte: Parte; dia: number; valores: number[]; horas: number[]; tono: (v: number) => string }) {
  const nombre = DIAS_DE_LA_SEMANA[dia - 1]
  return (
    <>
      <span className="self-center">{nombre}</span>
      {valores.map((v, i) => (
        <span
          key={horas[i]}
          title={`${nombre} de ${horas[i]} a ${horas[i] + 1}: ${v} ${v === 1 ? cosas(parte).slice(0, -1) : cosas(parte)}`}
          className={`h-5 rounded-sm sm:h-6 ${tono(v)}`}
        />
      ))}
    </>
  )
}

function QueVende({ clave, datos }: { clave: string; datos: EquipoDelPeriodo }) {
  const categorias = categoriasDe(clave, datos.categorias)
  const productos = productosDe(clave, datos.productos)
  return (
    <section className="grid gap-6 lg:grid-cols-2">
      <div className="space-y-3">
        <Encabezado titulo="Qué vende, por categoría" detalle="Sobre lo que vendió en el período." />
        {categorias.length === 0 ? (
          <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas en el período.</p>
        ) : (
          <div className={`${tarjeta} space-y-2.5 p-4`}>
            {categorias.map((c) => (
              <div key={c.categoria} className="space-y-1">
                <div className="flex items-baseline justify-between gap-2 text-sm">
                  <span className="min-w-0 truncate text-tinta">{c.categoria}</span>
                  <span className="shrink-0 text-xs tabular-nums text-piedra-600">{moneda.format(c.importe)} · {porcentaje(c.parte)}</span>
                </div>
                <div className="h-1.5 rounded-full bg-piedra-100" aria-hidden="true">
                  <div className="h-full rounded-full bg-marca-700" style={{ width: `${c.parte}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="space-y-3">
        <Encabezado titulo="Sus 10 productos más vendidos" detalle="Por importe." />
        {productos.length === 0 ? (
          <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Sin ventas en el período.</p>
        ) : (
          <div className={`${tarjeta} overflow-hidden`}>
            <table className="w-full table-auto text-sm">
              <thead>
                <tr className="border-b border-borde text-left text-xs text-piedra-500">
                  <th className="w-full px-3 py-2.5 font-medium sm:px-4">Producto</th>
                  <th className="hidden px-3 py-2.5 text-right font-medium sm:table-cell sm:px-4">Cantidad</th>
                  <th className="px-3 py-2.5 text-right font-medium sm:px-4">Importe</th>
                </tr>
              </thead>
              <tbody>
                {productos.map((p, i) => (
                  <tr key={`${p.descripcion}-${i}`} className="border-b border-borde align-top last:border-0">
                    <td className="min-w-0 px-3 py-2.5 break-words text-tinta sm:px-4">{p.descripcion}</td>
                    <td className="hidden px-3 py-2.5 text-right tabular-nums text-piedra-700 sm:table-cell sm:px-4">{decimal(p.cantidad)}</td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap tabular-nums text-piedra-700 sm:px-4">{moneda.format(p.importe)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}

function Margen({ f }: { f: FilaDeVendedor }) {
  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Margen que deja"
        detalle="Precio cobrado menos el costo del día de la venta, sólo de los productos que tenían costo cargado."
      />
      {f.margen === null ? (
        <p className={`${tarjeta} px-4 py-3 text-sm text-piedra-500`}>Ninguno de los productos que vendió tiene costo cargado.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
          <Dato titulo="Margen" valor={moneda.format(f.margen)} detalle={`${porcentaje(f.margen_porcentaje)} de lo vendido con costo`} negativo={f.margen < 0} />
          <Dato titulo="Con costo cargado" valor={moneda.format(f.datos.con_costo)} detalle={`${porcentaje(f.cobertura)} de lo que vendió`} alerta={(f.cobertura ?? 0) < 50} />
        </div>
      )}
      {f.margen !== null && (f.cobertura ?? 0) < 50 && (
        <Aviso>
          Menos de la mitad de lo que vendió tiene costo cargado: el margen sale de una parte chica de sus ventas y puede
          cambiar mucho cuando se carguen los costos.
        </Aviso>
      )}
    </section>
  )
}

function PreciosCambiados({ parte, f, datos, desde, hasta }: { parte: Parte; f: FilaDeVendedor; datos: EquipoDelPeriodo; desde: string; hasta: string }) {
  const filas = useMemo(() => preciosDe(f.clave, datos.precios_cambiados), [f.clave, datos])
  const orden = useOrden(`reporte-equipo-precios${sufijo(parte)}`, filas, {
    dia: (p) => p.dia,
    producto: (p) => p.descripcion,
    lista: (p) => p.precio_lista,
    cobrado: (p) => p.precio_cobrado,
    diferencia: (p) => p.diferencia,
  })
  const enPantalla = usePaginaEnPantalla(`reporte-equipo-precios${sufijo(parte)}`, orden.filas, [f.clave, desde, hasta, orden.orden])
  const d = f.datos
  const th = 'px-3 py-2.5 font-medium sm:px-4'
  const td = 'px-3 py-2.5 sm:px-4'
  return (
    <section className="space-y-3">
      <Encabezado
        titulo="Precios cambiados"
        detalle="Renglones en que se cambió el precio de la lista. Precios de contado, sin el recargo de la forma de pago."
        bajar={filas.length > 0 ? () => bajarListado(`precios-cambiados${sufijo(parte)}-${f.nombre}-${desde}-al-${hasta}.xlsx`, listadoDeLaParte(preciosAListado(f.nombre, orden.filas, desde, hasta), parte)) : undefined}
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <Dato titulo="Rebajados" valor={numero.format(d.rebajas)} detalle={`${moneda.format(d.rebajado)} que no se cobró`} alerta={d.rebajado > 0} />
        <Dato titulo="Cobrados de más" valor={numero.format(d.subas)} detalle="Por encima de la lista" />
      </div>
      {filas.length > 0 && (
        <div className={`${tarjeta} overflow-hidden`}>
          <table className="w-full table-auto text-sm">
            <thead>
              <tr className="border-b border-borde text-left text-xs text-piedra-500">
                <EncabezadoOrdenable columna="dia" orden={orden} className={`${th} hidden whitespace-nowrap sm:table-cell`}>Fecha</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="producto" orden={orden} className={`${th} w-full`}>Producto</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="lista" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap md:table-cell`}>Lista</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="cobrado" orden={orden} derecha className={`${th} hidden text-right whitespace-nowrap md:table-cell`}>Acordado</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="diferencia" orden={orden} derecha className={`${th} text-right whitespace-nowrap`}>Diferencia</EncabezadoOrdenable>
              </tr>
            </thead>
            <tbody>
              {enPantalla.filas.map((p, i) => (
                <tr key={`${p.venta_id}-${i}`} className="border-b border-borde align-top last:border-0">
                  <td className={`${td} hidden whitespace-nowrap text-piedra-600 sm:table-cell`}>{fechaCorta(p.dia)}</td>
                  <td className={`${td} min-w-0 break-words text-tinta`}>
                    {p.descripcion}
                    <p className="text-xs text-piedra-400">
                      {p.venta} · {decimal(p.cantidad)} × {moneda.format(p.precio_cobrado)}
                      <span className="md:hidden"> (lista {moneda.format(p.precio_lista)})</span>
                      {p.motivo ? ` · «${p.motivo}»` : ''}
                      {p.cambiado_por && <> · lo cambió {p.cambiado_por}</>}
                    </p>
                  </td>
                  <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 md:table-cell`}>{moneda.format(p.precio_lista)}</td>
                  <td className={`${td} hidden text-right whitespace-nowrap tabular-nums text-piedra-700 md:table-cell`}>{moneda.format(p.precio_cobrado)}</td>
                  <td className={`${td} text-right whitespace-nowrap tabular-nums ${p.diferencia > 0 ? 'text-amber-700' : 'text-piedra-600'}`}>
                    {p.diferencia > 0 ? '−' : '+'}{moneda.format(Math.abs(p.diferencia))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <Paginador pagina={enPantalla.pagina} total={enPantalla.total} className="border-t border-borde" />
        </div>
      )}
    </section>
  )
}

/* ═══════════════════════ Piezas ═══════════════════════ */

const porcentaje = (p: number | null) => (p === null ? '—' : `${numero.format(Math.round(p))}%`)
const decimal = (x: number) => numero.format(Math.round(x * 10) / 10)

function fechaCorta(f: string): string {
  const [a, m, d] = f.slice(0, 10).split('-')
  return `${d}/${m}/${a}`
}

function Encabezado({ titulo, detalle, bajar }: { titulo: string; detalle: string; bajar?: () => Promise<void> }) {
  const [bajando, setBajando] = useState(false)
  const [error, setError] = useState<string | null>(null)
  return (
    <div className="flex flex-wrap items-end justify-between gap-2">
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-tinta">{titulo}</h3>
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
  negativo = false,
  texto = false,
}: {
  titulo: string
  valor: string
  detalle: string
  alerta?: boolean
  /** Una pérdida: el importe va en rojo, como el margen negativo de Ventas. */
  negativo?: boolean
  /** Un nombre y no un importe: corta por palabras. */
  texto?: boolean
}) {
  return (
    <div className={`${tarjeta} min-w-0 p-4`}>
      <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">{titulo}</p>
      <p className={`mt-1 text-base font-semibold sm:text-xl ${negativo ? 'text-red-700' : 'text-tinta'} ${texto ? 'break-words' : 'break-all tabular-nums'}`}>{valor}</p>
      <p className={`mt-1 text-xs ${alerta ? 'text-amber-700' : 'text-piedra-500'}`}>{detalle}</p>
    </div>
  )
}

/* Mientras llega el período anterior, un renglón vacío del mismo alto: que la tabla no salte. */
function ComparacionOpcional({ c }: { c: Comparacion | null | undefined }) {
  if (c === undefined) return null
  return c ? <Variacion c={c} className="mt-0.5" /> : <p className="mt-0.5 text-xs">&nbsp;</p>
}

function Aviso({ children }: { children: ReactNode }) {
  return <p className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-900 ring-1 ring-amber-200">{children}</p>
}

function NoSePudo({ e }: { e: unknown }) {
  return (
    <p role="alert" className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
      {enCastellano(e, 'No se pudo traer las ventas del equipo: hace falta conexión con el servidor.')}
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

function Pildoras<T extends string>({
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
      {opciones.map(([v, t]) => (
        <Pildora key={v} activa={v === elegida} onClick={() => elegir(v)}>{t}</Pildora>
      ))}
    </div>
  )
}
