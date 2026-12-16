import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ETIQUETA_MOVIMIENTO, movimientosCuentaCorriente, type MovimientoCC } from '@/lib/api/clientes'
import type { Cliente } from '@/lib/api/clientes'
import { cajaAbierta } from '@/lib/api/caja'
import { numeroRecibo, type ReciboEmitido } from '@/lib/api/recibos'
import ModalCobranza from '@/components/ModalCobranza'
import { PonerPrecios } from '@/components/PendientesDeFacturar'
import RemitoFirmado from '@/components/RemitoFirmado'
import { firmasDeRemitos, firmasDeVentas } from '@/lib/api/remitoFirmado'
import { remitosPorFacturar } from '@/lib/api/remitoInterno'
import { abrirComprobante, abrirNoFiscal } from '@/lib/escritorio'
import { papelDeMovimiento, recibosDeMovimientos, tienePapel } from '@/lib/api/papeles'
import { enCastellano } from '@/lib/errores'
import { useAuth } from '@/auth/AuthProvider'
import { numeroNoFiscal } from '@/lib/api/noFiscal'
import { useTerminal } from '@/lib/terminal'
import { moneda } from '@/lib/tipos'
import { botonChico } from '@/estilos'
import { usePagina } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'
import { COLOR_MUESTRA, COLOR_RENGLON, ladoDeMovimiento } from '@/lib/colorMovimiento'

const fecha = new Intl.DateTimeFormat('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' })

export default function CuentaCorriente({
  cliente,
  saldo,
  puedeCobrar,
  onCambio,
}: {
  cliente: Cliente
  saldo: number
  puedeCobrar: boolean
  onCambio: () => void
}) {
  const qc = useQueryClient()
  const { terminal } = useTerminal()
  const [cobrando, setCobrando] = useState(false)
  const [recibo, setRecibo] = useState<ReciboEmitido | null>(null)
  const navegar = useNavigate()
  const [sinPapel, setSinPapel] = useState<string | null>(null)

  /*
    Tocar un renglón abre su papel: la factura o la proforma de la venta,
    la nota de crédito, el recibo. Auditoría de integralidad, punto 2.
  */
  async function abrirPapel(m: MovimientoCC) {
    setSinPapel(null)
    try {
      const papel = await papelDeMovimiento(m, recibos.data)
      if (!papel) setSinPapel('Ese movimiento no tiene un comprobante para abrir.')
      else if (papel.tipo === 'comprobante') await abrirComprobante(papel.id)
      else if (papel.tipo === 'no_fiscal') await abrirNoFiscal(papel.id)
      else navegar(`/recibo/${papel.id}`)
    } catch (e) {
      setSinPapel(enCastellano(e, 'No se pudo abrir el comprobante.'))
    }
  }

  // De a 50, el más nuevo primero (regla 17).
  const pagina = usePagina(`movimientos-cc-${cliente.id}`)
  const consultaMovimientos = useQuery({
    queryKey: ['movimientos-cc', cliente.id, pagina.desde],
    queryFn: () => movimientosCuentaCorriente(cliente.id, pagina),
    placeholderData: (antes) => antes,
  })
  const movimientos = { ...consultaMovimientos, data: consultaMovimientos.data?.filas }

  // El recibo de cada cobro: el recibo apunta al movimiento, no al revés.
  const cobros = (movimientos.data ?? []).filter((m) => m.tipo === 'cobranza').map((m) => m.id)
  const recibos = useQuery({
    queryKey: ['recibos-de-movimientos', cobros],
    queryFn: () => recibosDeMovimientos(cobros),
    enabled: cobros.length > 0,
  })

  // El remito firmado de cada venta, si ya subieron la foto.
  const ventas = (movimientos.data ?? [])
    .filter((m) => m.referencia_tipo === 'venta' && m.tipo === 'venta' && m.referencia_id)
    .map((m) => m.referencia_id!)
  const firmas = useQuery({
    queryKey: ['remitos-firmados', 'ventas', ventas],
    queryFn: () => firmasDeVentas(ventas),
    enabled: ventas.length > 0,
  })

  /*
    Los remitos internos que todavía no tienen precio: la mercadería ya
    se la llevó, la deuda todavía no existe.
  */
  const { tienePermiso } = useAuth()
  const sinPrecio = useQuery({
    queryKey: ['remitos-por-facturar', cliente.id],
    queryFn: () => remitosPorFacturar(cliente.id),
    enabled: cliente.cuenta_corriente,
  })
  const idsSinPrecio = (sinPrecio.data ?? []).map((r) => r.id)

  /*
    Facturarlos desde acá, sin ir a Facturación a buscar al mismo cliente
    (auditoría de integralidad, punto 1). Vienen todos marcados, como
    allá; se desmarca lo que no va.
  */
  const puedeFactura = tienePermiso('facturacion.emitir')
  const puedeInterno = tienePermiso('facturacion.vender_sin_factura')
  const [fuera, setFuera] = useState<Set<string>>(new Set())
  const [poniendoPrecios, setPoniendoPrecios] = useState(false)
  const [avisoFactura, setAvisoFactura] = useState<{ texto: string; error: boolean } | null>(null)
  const elegidos = (sinPrecio.data ?? []).filter((r) => !fuera.has(r.id))
  const alternar = (id: string) =>
    setFuera((s) => {
      const n = new Set(s)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const firmasSinPrecio = useQuery({
    queryKey: ['remitos-firmados', 'remitos', idsSinPrecio],
    queryFn: () => firmasDeRemitos(idsSinPrecio),
    enabled: idsSinPrecio.length > 0,
  })

  const caja = useQuery({
    queryKey: ['caja'],
    queryFn: () => cajaAbierta(),
    enabled: !!terminal,
  })

  if (!cliente.cuenta_corriente) {
    return (
      <div className="rounded-xl border border-dashed border-borde bg-white/60 p-10 text-center">
        <p className="text-sm text-piedra-500">
          Este cliente no tiene cuenta corriente habilitada. Se activa en la pestaña de datos.
        </p>
      </div>
    )
  }

  const disponible = cliente.limite_credito != null ? cliente.limite_credito - saldo : null

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {/* El saldo con el color de su lado: ámbar si debe, verde si tiene a favor. */}
        <div
          className={`rounded-xl p-4 shadow-sm ring-1 ${
            saldo > 0 ? 'bg-amber-50 ring-amber-300' : saldo < 0 ? 'bg-verde-50 ring-verde-300' : 'bg-white ring-borde'
          }`}
        >
          <p className="text-xs font-medium text-piedra-500">Saldo</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              saldo > 0 ? 'text-amber-900' : 'text-verde-700'
            }`}
          >
            {moneda.format(saldo)}
          </p>
          <p className={`text-xs font-medium ${saldo > 0 ? 'text-amber-800' : saldo < 0 ? 'text-verde-700' : 'text-piedra-400'}`}>
            {saldo > 0 ? 'nos debe' : saldo < 0 ? 'a favor del cliente' : 'sin deuda'}
          </p>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-borde">
          <p className="text-xs font-medium text-piedra-500">Límite</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-tinta">
            {cliente.limite_credito != null ? moneda.format(cliente.limite_credito) : '—'}
          </p>
          <p className="text-xs text-piedra-400">
            {cliente.limite_credito != null ? 'tope de crédito' : 'sin límite'}
          </p>
        </div>
        <div className="rounded-xl bg-white p-4 shadow-sm ring-1 ring-borde">
          <p className="text-xs font-medium text-piedra-500">Disponible</p>
          <p
            className={`mt-1 text-2xl font-semibold tabular-nums ${
              disponible != null && disponible < 0 ? 'text-red-700' : 'text-tinta'
            }`}
          >
            {disponible != null ? moneda.format(disponible) : '—'}
          </p>
          <p className="text-xs text-piedra-400">
            {disponible != null && disponible < 0 ? 'excedido' : 'puede seguir comprando'}
          </p>
        </div>
      </div>

      {/*
        El resumen para mandarle al cliente. Va siempre, también con saldo
        cero: un cliente que pagó todo puede pedir el detalle de lo que
        compró y pagó en el mes.
      */}
      <Link
        to={`/cuenta-corriente/${cliente.id}`}
        className="inline-block rounded-lg px-4 py-2.5 text-sm font-medium text-marca-700 ring-1 ring-borde hover:bg-marca-50"
      >
        Resumen de cuenta (PDF)
      </Link>

      {recibo && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-verde-50 px-4 py-3 ring-1 ring-verde-200">
          <p className="text-sm font-medium text-verde-800">
            Recibo {numeroRecibo(recibo.serie, recibo.numero)} por {moneda.format(recibo.total)}.
          </p>
          <Link
            to={`/recibo/${recibo.id}`}
            className="rounded-lg bg-white px-3 py-1.5 text-sm font-medium text-marca-700 ring-1 ring-borde hover:bg-marca-50"
          >
            Imprimir o mandar por mail
          </Link>
        </div>
      )}

      {/*
        Va también sin deuda: hay clientes que pagan de más o adelantan, y
        la cuenta queda en negativo, a su favor.
      */}
      {puedeCobrar && (
        <button
          onClick={() => setCobrando(true)}
          className="rounded-lg bg-verde-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-verde-500"
        >
          Registrar cobranza
        </button>
      )}

      {!!sinPrecio.data?.length && (
        <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-amber-200">
          <div className="border-b border-amber-200 bg-amber-50 px-5 py-2.5">
            <p className="text-xs font-medium tracking-wide text-amber-800 uppercase">Pendientes de facturar</p>
            <p className="text-xs text-amber-700">Se llevó la mercadería; el importe entra cuando se factura.</p>
          </div>
          <ul className="divide-y divide-piedra-100 text-sm">
            {sinPrecio.data.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-5 py-2.5">
                {(puedeFactura || puedeInterno) && sinPrecio.data!.length > 1 && (
                  <input
                    type="checkbox"
                    checked={!fuera.has(r.id)}
                    onChange={() => alternar(r.id)}
                    aria-label={`Incluir el remito ${numeroNoFiscal('remito', r.serie, r.numero)}`}
                  />
                )}
                <button
                  onClick={() => abrirNoFiscal(r.id)}
                  className="font-mono text-xs text-marca-700 underline"
                >
                  {numeroNoFiscal('remito', r.serie, r.numero)}
                </button>
                <span className="text-xs text-piedra-500 tabular-nums">
                  {fecha.format(new Date(`${r.fecha}T12:00:00`))}
                </span>
                <span className="text-xs text-piedra-500">{r.unidades} u. · sin precio</span>
                <span className="ml-auto">
                  <RemitoFirmado
                    remitoId={r.id}
                    fechaRemito={r.fecha}
                    firma={firmasSinPrecio.data?.get(r.id) ?? null}
                    puedeSubir={tienePermiso('facturacion.no_fiscal_emitir')}
                    onCambio={() => qc.invalidateQueries({ queryKey: ['remitos-firmados'] })}
                  />
                </span>
              </li>
            ))}
          </ul>
          {(puedeFactura || puedeInterno) && (
            <div className="flex justify-end border-t border-amber-100 px-5 py-2.5">
              <button
                onClick={() => {
                  setAvisoFactura(null)
                  setPoniendoPrecios(true)
                }}
                disabled={!elegidos.length}
                className={botonChico.principal}
              >
                {elegidos.length > 1 ? `Poner precios y facturar ${elegidos.length} remitos` : 'Poner precios y facturar'}
              </button>
            </div>
          )}
        </div>
      )}

      {avisoFactura && (
        <p
          role={avisoFactura.error ? 'alert' : undefined}
          className={`rounded-xl px-4 py-3 text-sm ring-1 ${
            avisoFactura.error ? 'bg-red-50 text-red-700 ring-red-200' : 'bg-verde-50 font-medium text-verde-800 ring-verde-200'
          }`}
        >
          {avisoFactura.texto}
        </p>
      )}

      {poniendoPrecios && (
        <PonerPrecios
          cliente={cliente.nombre}
          remitos={elegidos}
          puedeFactura={puedeFactura}
          puedeInterno={puedeInterno}
          dondeReintentar="desde Comprobantes → Facturación"
          onCerrar={() => setPoniendoPrecios(false)}
          onListo={(texto, error) => {
            setPoniendoPrecios(false)
            setFuera(new Set())
            setAvisoFactura(error ? { texto: error, error: true } : { texto, error: false })
            onCambio()
          }}
          onAviso={(texto) => setAvisoFactura({ texto, error: false })}
        />
      )}

      <div className="overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-borde">
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b border-borde px-5 py-2.5">
          <p className="text-xs font-medium tracking-wide text-piedra-400 uppercase">Movimientos</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-piedra-500">
            <span className="inline-flex items-center gap-1.5">
              <span className={`inline-block size-3 rounded-sm ${COLOR_MUESTRA.compra}`} aria-hidden />
              Compras
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className={`inline-block size-3 rounded-sm ${COLOR_MUESTRA.pago}`} aria-hidden />
              Pagos y créditos
            </span>
          </p>
        </div>
        {sinPapel && (
          <p role="alert" className="border-b border-borde bg-amber-50 px-5 py-2 text-xs text-amber-900">
            {sinPapel}
          </p>
        )}
        {/*
          Un renglón por movimiento, sin columnas de ancho fijo: la ficha
          del cliente es angosta, y con fecha, concepto, vencimiento e
          importe en columnas la tabla se desplazaba hacia el costado. El
          concepto se lleva el ancho; la fecha y el vencimiento van debajo.
        */}
        <ul className="max-h-[26rem] divide-y divide-piedra-100 overflow-y-auto text-sm">
          {movimientos.isPending && <li className="px-5 py-8 text-center text-piedra-400">Cargando…</li>}
          {!movimientos.isPending && !movimientos.data?.length && (
            <li className="px-5 py-8 text-center text-piedra-400">Todavía no hay movimientos.</li>
          )}
          {movimientos.data?.map((m) => {
            const vencido = m.importe > 0 && m.vencimiento && new Date(m.vencimiento) < new Date()
            return (
              <li key={m.id} className={`flex items-start gap-3 py-2.5 pr-5 pl-4 ${COLOR_RENGLON[ladoDeMovimiento(m.importe)]}`}>
                <div className="min-w-0 flex-1">
                  {tienePapel(m, recibos.data) ? (
                    <button
                      onClick={() => abrirPapel(m)}
                      className="break-words text-left text-tinta underline decoration-piedra-300 underline-offset-2 hover:text-marca-700 hover:decoration-marca-500"
                    >
                      {m.concepto ?? ETIQUETA_MOVIMIENTO[m.tipo]}
                    </button>
                  ) : (
                    <p className="break-words text-tinta">{m.concepto ?? ETIQUETA_MOVIMIENTO[m.tipo]}</p>
                  )}
                  <p className="text-xs text-piedra-400">
                    <span className="tabular-nums">{fecha.format(new Date(m.ocurrido_en))}</span>
                    {' · '}
                    {ETIQUETA_MOVIMIENTO[m.tipo] ?? m.tipo}
                    {m.usuario && ` · ${m.usuario.nombre}`}
                    {m.vencimiento && (
                      <span className={vencido ? 'font-medium text-red-700' : ''}>
                        {' · '}vence {fecha.format(new Date(m.vencimiento))}
                      </span>
                    )}
                  </p>
                  {(() => {
                    const firma = m.tipo === 'venta' && m.referencia_id ? firmas.data?.get(m.referencia_id) : undefined
                    return (
                      firma && (
                        <p className="text-xs text-piedra-400">
                          Remito {numeroNoFiscal('remito', firma.serie, firma.numero)} ·{' '}
                          <RemitoFirmado
                            remitoId={firma.remito_id}
                            fechaRemito={firma.firmado_el}
                            firma={firma}
                            puedeSubir={false}
                            onCambio={() => undefined}
                          />
                        </p>
                      )
                    )
                  })()}
                </div>
                <p
                  className={`shrink-0 whitespace-nowrap text-right font-medium tabular-nums ${
                    m.importe > 0 ? 'text-amber-900' : 'text-verde-700'
                  }`}
                >
                  {m.importe > 0 ? '' : '−'}
                  {moneda.format(Math.abs(m.importe))}
                </p>
              </li>
            )
          })}
        </ul>
        <Paginador pagina={pagina} total={consultaMovimientos.data?.total} cargando={consultaMovimientos.isFetching} className="border-t border-borde" />
      </div>

      {cobrando && (
        <ModalCobranza
          cliente={cliente}
          saldo={saldo}
          cajaId={caja.data?.id ?? null}
          onListo={(r) => {
            setCobrando(false)
            setRecibo(r)
            qc.invalidateQueries({ queryKey: ['movimientos-cc', cliente.id] })
            onCambio()
          }}
          onCancelar={() => setCobrando(false)}
        />
      )}
    </div>
  )
}
