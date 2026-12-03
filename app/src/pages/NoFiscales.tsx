import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { pedirTexto } from '@/components/Dialogo'
import {
  ETIQUETA_NO_FISCAL,
  anularNoFiscal,
  listarNoFiscales,
  todosLosNoFiscales,
  mandarPresupuestoACaja,
  noFiscalesAListado,
  numeroNoFiscal,
} from '@/lib/api/noFiscal'
import type { FilaNoFiscal, TipoNoFiscal } from '@/lib/api/noFiscal'
import { abrirComprobante, abrirNoFiscal } from '@/lib/escritorio'
import { bajarListado } from '@/lib/importacion/exportar'
import { confirmar } from '@/components/Dialogo'
import { facturarComprobanteInterno } from '@/lib/api/facturacion'
import { mandarSolaACuentaCorriente } from '@/lib/api/facturaPorMail'
import { moneda } from '@/lib/tipos'
import { imprimirOAbrirComprobante } from '@/lib/comprobante/imprimirDirecto'
import { useTerminal } from '@/lib/terminal'
import PendientesDeFacturar from '@/components/PendientesDeFacturar'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import { useOrdenElegido } from '@/lib/useOrden'
import { usePagina } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'
import PanelDeFiltros from '@/components/PanelDeFiltros'
import { FILTROS_VACIOS, hayFiltros } from '@/lib/filtros'
import type { Filtros } from '@/lib/filtros'
import { useDiferido } from '@/lib/useDiferido'

/*
  El archivo de los comprobantes que numera Gross.

  Es la otra mitad de Remitos: aquella pantalla contesta "qué sale hoy",
  ésta contesta "qué se emitió y dónde está". Por eso están separadas —
  una es una pantalla de trabajo y la otra es un archivo.

  "Registro, veo y exporto" es el criterio que planteó Lucas en el punto
  12 de sus sugerencias, y las tres partes están acá.
*/

/*
  Desde el 13/11 es una pantalla por documento, cada una su pestaña en
  Comprobantes: Proformas emitidas, Comprobantes de entrega y
  Presupuestos. Antes era una sola, «Comprobantes no fiscales», con un
  filtro, y mezclaba papeles que se buscan por razones distintas.
*/
const TEXTOS: Partial<Record<TipoNoFiscal, { titulo: string; bajada: string; archivo: string; vacio: string }>> = {
  comprobante_interno: {
    titulo: 'Proformas emitidas',
    bajada: 'Las ventas que salieron sin factura. Una proforma de una venta cobrada se puede facturar.',
    archivo: 'proformas',
    vacio: 'Todavía no se emitió ninguna proforma.',
  },
  comprobante_entrega: {
    titulo: 'Comprobantes de entrega',
    bajada: 'Lo que firmó quien retiró mercadería a cuenta corriente o fiada.',
    archivo: 'comprobantes-de-entrega',
    vacio: 'Todavía no se emitió ningún comprobante de entrega.',
  },
  presupuesto: {
    titulo: 'Presupuestos',
    bajada: 'Se mandan a la caja para cobrarlos.',
    archivo: 'presupuestos',
    vacio: 'Todavía no se emitió ningún presupuesto.',
  },
}

export default function NoFiscales({ tipo }: { tipo: TipoNoFiscal }) {
  const { tienePermiso } = useAuth()
  const qc = useQueryClient()
  const { terminal } = useTerminal()
  const filtro = tipo
  const textos = TEXTOS[tipo] ?? TEXTOS.presupuesto!
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const puedeVer = tienePermiso('facturacion.no_fiscal_ver')
  const puedeAnular = tienePermiso('facturacion.no_fiscal_anular')
  const puedeFacturar = tienePermiso('facturacion.emitir')

  // La búsqueda avanzada y el orden van a la base, que trae de a 50.
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VACIOS)
  const filtrosDiferidos = useDiferido(filtros)
  const orden = useOrdenElegido(`no-fiscales-${tipo}`)
  const pagina = usePagina(`no-fiscales-${tipo}`, [filtro, filtrosDiferidos, orden.orden])
  const consulta = useQuery({
    queryKey: ['no-fiscales', filtro, filtrosDiferidos, orden.orden, pagina.desde],
    queryFn: () => listarNoFiscales(filtro, filtrosDiferidos, { desde: pagina.desde, hasta: pagina.hasta, orden: orden.orden }),
    enabled: puedeVer,
    placeholderData: (antes) => antes,
  })
  const filas = { ...consulta, data: consulta.data?.filas }

  /*
    El presupuesto no se "convierte en factura" acá.

    Se manda a la cola de la caja, y la factura sale al cobrarlo por el
    camino de siempre. Tener un segundo camino a la facturación sería
    tener dos lugares donde se decide lo mismo, y el día que se separen
    nadie va a saber cuál tiene razón.
  */
  const aCaja = useMutation({
    mutationFn: (ventaId: string) => mandarPresupuestoACaja(ventaId),
    onSuccess: () => {
      setError(null)
      setAviso('El presupuesto pasó a la cola de la caja. Se factura al cobrarlo.')
      qc.invalidateQueries({ queryKey: ['no-fiscales'] })
      qc.invalidateQueries({ queryKey: ['cola-caja'] })
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo mandar a la caja.'),
  })

  /*
    El comprobante interno que el cliente después quiere con factura.
    Sale con los mismos renglones y la fecha de hoy; el stock y la caja
    no se tocan, porque la venta ya está cobrada.
  */
  const facturar = useMutation({
    mutationFn: (id: string) => facturarComprobanteInterno(id),
    onSuccess: ({ cae, comprobanteId, problema }) => {
      qc.invalidateQueries({ queryKey: ['no-fiscales'] })
      qc.invalidateQueries({ queryKey: ['comprobantes'] })
      if (problema) {
        setAviso(null)
        setError(`La factura quedó armada, pero ARCA no la autorizó todavía: ${problema} Se reintenta desde Facturación.`)
        return
      }
      setError(null)
      const texto = `Factura autorizada por ARCA. CAE ${cae}`
      setAviso(texto)
      void imprimirOAbrirComprobante(comprobanteId, terminal)
      void mandarSolaACuentaCorriente(comprobanteId).then((mail) => {
        if (mail) setAviso(`${texto} ${mail}`)
      })
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo facturar.'),
  })

  const anular = useMutation({
    mutationFn: ({ id, motivo }: { id: string; motivo: string }) => anularNoFiscal(id, motivo),
    onSuccess: () => {
      setError(null)
      setAviso('Comprobante anulado.')
      qc.invalidateQueries({ queryKey: ['no-fiscales'] })
      qc.invalidateQueries({ queryKey: ['remitos'] })
      qc.invalidateQueries({ queryKey: ['remitos-sin-cobrar'] })
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo anular.'),
  })

  async function exportar() {
    if (!consulta.data?.total) return
    // Todo lo que cumple la búsqueda, no sólo la página a la vista.
    const todas = await todosLosNoFiscales(filtro, filtrosDiferidos, orden.orden)
    const hoy = new Date().toISOString().slice(0, 10)
    await bajarListado(`${textos.archivo}-${hoy}.xlsx`, noFiscalesAListado(todas))
  }

  if (!puedeVer) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
        No tenés permiso para ver estos comprobantes.
      </p>
    )
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-tinta">{textos.titulo}</h1>
          <p className="text-sm text-piedra-500">{textos.bajada}</p>
        </div>
        <button
          onClick={exportar}
          disabled={!consulta.data?.total}
          className="rounded-lg border border-borde px-4 py-2 text-sm font-medium text-tinta hover:bg-piedra-50 disabled:opacity-40"
        >
          Exportar a Excel
        </button>
      </div>

      {error && (
        <p role="alert" className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 ring-1 ring-red-200">
          {error}
        </p>
      )}
      {aviso && (
        <p className="rounded-xl bg-verde-50 px-4 py-3 text-sm text-verde-800 ring-1 ring-verde-200">
          {aviso}
        </p>
      )}

      {/* Las proformas a precio de lista que esperan el definitivo (13/11). */}
      {tipo === 'comprobante_interno' && (
        <PendientesDeFacturar
          tipo="comprobante_interno"
          puedeFactura={puedeFacturar}
          puedeInterno={tienePermiso('facturacion.vender_sin_factura')}
          onAviso={setAviso}
          onError={setError}
        />
      )}

      <PanelDeFiltros
        valor={filtros}
        onCambio={setFiltros}
        campos={{
          fechas: true,
          persona: 'Cliente',
          numero: 'Número',
          ejemploNumero: '12 o CAJA1-12',
          estados: [
            { valor: 'emitido', etiqueta: 'Vigentes' },
            { valor: 'anulado', etiqueta: 'Anulados' },
          ],
        }}
      />

      {filas.isPending ? (
        <p className="text-sm text-piedra-500">Cargando…</p>
      ) : (filas.data?.length ?? 0) === 0 ? (
        <div className="grid place-items-center rounded-xl border border-dashed border-borde bg-white/60 py-12">
          <p className="text-sm text-piedra-400">{hayFiltros(filtros) ? 'Ninguno cumple la búsqueda.' : textos.vacio}</p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl bg-white ring-1 ring-borde">
          <table className="w-full text-sm">
            <thead className="border-b border-borde text-left text-xs text-piedra-500">
              <tr>
                <EncabezadoOrdenable columna="tipo" orden={orden} className="hidden px-3 py-2 font-medium xl:table-cell">Tipo</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="numero" orden={orden} className="px-3 py-2 font-medium">Número</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="fecha" orden={orden} className="hidden px-3 py-2 font-medium md:table-cell">Fecha</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="cliente" orden={orden} className="hidden px-3 py-2 font-medium sm:table-cell">Cliente</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="total" orden={orden} derecha className="px-3 py-2 text-right font-medium">Total</EncabezadoOrdenable>
                <EncabezadoOrdenable columna="estado" orden={orden} className="hidden px-3 py-2 font-medium sm:table-cell">Estado</EncabezadoOrdenable>
                <th className="px-3 py-2" />
              </tr>
            </thead>
            <tbody>
              {(filas.data ?? []).map((f) => (
                <Fila
                  key={f.id}
                  f={f}
                  puedeAnular={puedeAnular}
                  puedeFacturar={puedeFacturar}
                  trabajando={aCaja.isPending || anular.isPending || facturar.isPending}
                  onACaja={() => f.venta_id && aCaja.mutate(f.venta_id)}
                  onFacturar={async () => {
                    const sigue = await confirmar({
                      titulo: `¿Facturar ${numeroNoFiscal(f.tipo_clave, f.serie, f.numero)}?`,
                      detalle: `Sale la factura a ${f.receptor_nombre} por ${moneda.format(f.total)}, con fecha de hoy. El stock y la caja no se tocan.`,
                      aceptar: 'Facturar',
                    })
                    if (sigue) facturar.mutate(f.id)
                  }}
                  onAnular={async () => {
                    const motivo = await pedirTexto({
                      titulo: `¿Anular ${numeroNoFiscal(f.tipo_clave, f.serie, f.numero)}?`,
                      detalle: 'Queda registrado con tu nombre. El número no se reutiliza.',
                      etiqueta: '¿Por qué se anula?',
                      minimo: 3,
                      aceptar: 'Anular',
                      peligro: true,
                    })
                    if (motivo) anular.mutate({ id: f.id, motivo })
                  }}
                />
              ))}
            </tbody>
          </table>
          <Paginador pagina={pagina} total={consulta.data?.total} cargando={consulta.isFetching} className="border-t border-borde" />
        </div>
      )}
    </div>
  )
}

function Fila({
  f,
  puedeAnular,
  puedeFacturar,
  trabajando,
  onACaja,
  onFacturar,
  onAnular,
}: {
  f: FilaNoFiscal
  puedeAnular: boolean
  puedeFacturar: boolean
  trabajando: boolean
  onACaja: () => void
  onFacturar: () => void
  onAnular: () => void
}) {
  const vencido =
    f.tipo_clave === 'presupuesto' &&
    f.estado === 'emitido' &&
    !!f.valido_hasta &&
    f.valido_hasta < new Date().toISOString().slice(0, 10)

  // Un presupuesto se puede mandar a cobrar sólo mientras su venta siga
  // siendo un borrador. Si ya está en la caja o cobrada, no hay nada que
  // mandar.
  const puedeIrACaja =
    f.tipo_clave === 'presupuesto' && f.estado === 'emitido' && f.venta_estado === 'borrador'

  // El comprobante interno de una venta ya cobrada se puede facturar,
  // salvo que se haya cobrado «A cuenta corriente»: esa venta ya espera
  // su factura en Por facturar, y la base no deja hacerle otra.
  const enPorFacturar =
    f.tipo_clave === 'comprobante_interno' && f.estado === 'emitido' && f.venta_documentacion === 'a_facturar'
  const sePuedeFacturar =
    puedeFacturar &&
    f.tipo_clave === 'comprobante_interno' &&
    f.estado === 'emitido' &&
    f.venta_estado === 'cobrada' &&
    f.venta_documentacion === 'no_fiscal'

  const estado =
    f.estado === 'anulado' ? (
      <span className="rounded bg-piedra-100 px-1.5 py-0.5 text-piedra-600">anulado</span>
    ) : f.estado === 'convertido' ? (
      f.convertido_en_comprobante_id ? (
        <button
          onClick={() => abrirComprobante(f.convertido_en_comprobante_id!)}
          className="rounded bg-verde-100 px-1.5 py-0.5 text-verde-800 underline"
          title="Ver la factura"
        >
          facturado
        </button>
      ) : (
        <span className="rounded bg-verde-100 px-1.5 py-0.5 text-verde-800">facturado</span>
      )
    ) : f.tipo_clave === 'comprobante_interno' && f.facturar_despues && !f.venta_id ? (
      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">a convenir</span>
    ) : enPorFacturar ? (
      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900" title="Se factura desde Por facturar">
        por facturar
      </span>
    ) : vencido ? (
      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">vencido</span>
    ) : f.valido_hasta ? (
      <span className="text-piedra-500">
        vale hasta {new Date(`${f.valido_hasta}T00:00:00`).toLocaleDateString('es-AR')}
      </span>
    ) : (
      <span className="text-piedra-500">emitido</span>
    )

  /*
    En el celular quedan el número, el total y lo que se puede hacer; el
    tipo, la fecha, el cliente y el estado van debajo del número. Sin
    desplazamiento hacia el costado en ningún ancho.
  */
  return (
    <tr className="border-b border-piedra-100 last:border-0">
      <td className="hidden whitespace-nowrap px-3 py-2 align-top text-piedra-600 xl:table-cell">
        {ETIQUETA_NO_FISCAL[f.tipo_clave]}
      </td>
      <td className="px-3 py-2 align-top">
        <p className="whitespace-nowrap font-medium tabular-nums text-tinta">
          {numeroNoFiscal(f.tipo_clave, f.serie, f.numero)}
        </p>
        <p className="text-xs text-piedra-500 xl:hidden">
          {ETIQUETA_NO_FISCAL[f.tipo_clave]}
          <span className="md:hidden"> · {new Date(`${f.fecha}T00:00:00`).toLocaleDateString('es-AR')}</span>
        </p>
        <p className="text-xs text-piedra-700 sm:hidden">{f.receptor_nombre}</p>
        <p className="mt-0.5 text-xs sm:hidden">{estado}</p>
      </td>
      <td className="hidden whitespace-nowrap px-3 py-2 align-top tabular-nums text-piedra-600 md:table-cell">
        {new Date(`${f.fecha}T00:00:00`).toLocaleDateString('es-AR')}
      </td>
      <td className="hidden px-3 py-2 align-top text-piedra-700 sm:table-cell">{f.receptor_nombre}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right align-top tabular-nums text-piedra-700">
        {/* El comprobante de entrega no lleva precios: tampoco acá. */}
        {f.total > 0 && f.tipo_clave !== 'comprobante_entrega' ? moneda.format(f.total) : '—'}
      </td>
      <td className="hidden px-3 py-2 align-top text-xs sm:table-cell">{estado}</td>
      <td className="whitespace-nowrap px-3 py-2 text-right align-top">
        <div className="flex flex-col items-end gap-1.5 xl:flex-row xl:justify-end xl:gap-2">
          {puedeIrACaja && (
            <button
              onClick={onACaja}
              disabled={trabajando}
              className="text-xs font-medium text-marca-700 underline disabled:opacity-40"
            >
              Mandar a cobrar
            </button>
          )}
          {sePuedeFacturar && (
            <button
              onClick={onFacturar}
              disabled={trabajando}
              className="text-xs font-medium text-marca-700 underline disabled:opacity-40"
            >
              Facturar
            </button>
          )}
          {f.estado !== 'anulado' && (
            <button onClick={() => abrirNoFiscal(f.id)} className="text-xs text-marca-700 underline">
              Ver
            </button>
          )}
          {puedeAnular && f.estado === 'emitido' && (
            <button
              onClick={onAnular}
              disabled={trabajando}
              className="text-xs text-piedra-400 underline hover:text-red-600 disabled:opacity-40"
            >
              Anular
            </button>
          )}
        </div>
      </td>
    </tr>
  )
}
