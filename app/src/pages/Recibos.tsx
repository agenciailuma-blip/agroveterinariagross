import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useAuth } from '@/auth/AuthProvider'
import { listarRecibos, numeroRecibo, totalCobrado } from '@/lib/api/recibos'
import { fechaCorta } from '@/lib/comprobante/presentacion'
import { enCastellano } from '@/lib/errores'
import { boton, tarjeta } from '@/estilos'
import ReciboLibre from '@/components/ReciboLibre'
import PanelDeFiltros from '@/components/PanelDeFiltros'
import { FILTROS_VACIOS, hayFiltros } from '@/lib/filtros'
import type { Filtros } from '@/lib/filtros'
import { useDiferido } from '@/lib/useDiferido'
import { moneda } from '@/lib/tipos'
import { usePaginaEnPantalla } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'

/*
  El registro de recibos: «¿le hicimos el recibo a fulano?», «¿qué es
  el 0001-00000012?». Búsqueda avanzada por fechas, cliente, número
  —«12», «00000012», «0001-00000012»— y vigentes o anulados. Va a la
  base: la lista trae sólo los últimos 300.
*/
export default function Recibos() {
  const { tienePermiso } = useAuth()
  const [filtros, setFiltros] = useState<Filtros>(FILTROS_VACIOS)
  const filtrosDiferidos = useDiferido(filtros)
  const [libre, setLibre] = useState(false)
  const puede =
    tienePermiso('cuentacorriente.ver') || tienePermiso('cuentacorriente.cobrar') || tienePermiso('fiados.ver')

  const recibos = useQuery({
    queryKey: ['recibos', filtrosDiferidos],
    queryFn: () => listarRecibos('', filtrosDiferidos),
    enabled: puede,
    placeholderData: (antes) => antes,
  })
  const enPantalla = usePaginaEnPantalla('recibos', recibos.data ?? [], [filtrosDiferidos])

  if (!puede) {
    return (
      <p className="rounded-xl bg-piedra-50 px-4 py-3 text-sm text-piedra-600 ring-1 ring-borde">
        No tenés permiso para ver los recibos.
      </p>
    )
  }

  const filas = recibos.data ?? []
  const total = totalCobrado(filas)
  const anulados = filas.filter((r) => r.anulado_en).length

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-tinta">Recibos</h1>
          <p className="text-sm text-piedra-500">
            Las cobranzas de cuenta corriente, los pagos de fiados y los recibos libres, cada uno con su número.
          </p>
        </div>
        {/* Reunión del 19/11: un pago que no es de cuenta corriente, con su recibo. */}
        {tienePermiso('cuentacorriente.cobrar') && (
          <button onClick={() => setLibre(true)} className={boton.secundario}>
            Recibo libre
          </button>
        )}
      </div>
      {libre && <ReciboLibre onCerrar={() => setLibre(false)} />}

      <PanelDeFiltros
        valor={filtros}
        onCambio={setFiltros}
        campos={{
          fechas: true,
          persona: 'Cliente',
          numero: 'Número',
          ejemploNumero: '12 o 1-12',
          estados: [
            { valor: 'vigente', etiqueta: 'Vigentes' },
            { valor: 'anulado', etiqueta: 'Anulados' },
          ],
        }}
      />

      {recibos.isPending ? (
        <p className="text-sm text-piedra-500">Cargando…</p>
      ) : recibos.isError ? (
        <p role="alert" className="text-sm text-red-700">
          {enCastellano(recibos.error, 'No se pudieron leer los recibos.')}
        </p>
      ) : filas.length === 0 ? (
        <div className="grid place-items-center rounded-xl border border-dashed border-borde bg-white/60 px-4 py-12">
          <p className="text-center text-sm text-piedra-400">
            {hayFiltros(filtros) ? 'No hay recibos con esa búsqueda.' : 'Todavía no se emitió ningún recibo.'}
          </p>
        </div>
      ) : (
        <>
          <p className="text-xs text-piedra-500">
            {filas.length === 1 ? 'Un recibo' : `${filas.length} recibos`} · {moneda.format(total)}
            {anulados > 0 && ` · ${anulados === 1 ? '1 anulado' : `${anulados} anulados`}, sin sumar`}
          </p>
          <ul className={`${tarjeta} divide-y divide-piedra-100`}>
            {enPantalla.filas.map((r) => (
              <li key={r.id} className="flex items-stretch">
                <Link
                  to={`/recibo/${r.id}`}
                  className="flex min-w-0 flex-1 flex-wrap items-start justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-piedra-50"
                >
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="truncate text-sm font-medium text-tinta">{r.cliente_nombre}</p>
                    <p className="text-xs text-piedra-500">
                      <span className="font-mono">{numeroRecibo(r.serie, r.numero)}</span> · {fechaCorta(r.fecha)}
                      {r.libre && ' · libre'}
                      {r.medios && ` · ${r.medios}`}
                      {r.orden_numero && ` · orden ${r.orden_numero} del vendedor`}
                      {r.emitido_por_nombre && ` · ${r.emitido_por_nombre}`}
                    </p>
                  </div>
                  <div className="ml-auto shrink-0 text-right">
                    <p
                      className={`text-sm font-semibold tabular-nums ${r.anulado_en ? 'text-piedra-400 line-through' : 'text-tinta'}`}
                    >
                      {moneda.format(r.total)}
                    </p>
                    {r.anulado_en ? (
                      <p className="text-xs font-medium text-red-700">Anulado</p>
                    ) : r.mail_estado && (
                      <p className={`text-xs ${r.mail_estado === 'enviado' ? 'text-verde-700' : 'text-red-700'}`}>
                        {r.mail_estado === 'enviado' ? 'Mandado por mail' : 'El mail no salió'}
                      </p>
                    )}
                  </div>
                </Link>
                {/* Auditoría de integralidad, punto 6: del recibo a cómo quedó la cuenta. */}
                {r.cliente_id && !r.libre && (
                  <Link
                    to={`/clientes?c=${r.cliente_id}`}
                    className="flex shrink-0 items-center border-l border-piedra-100 px-3 text-xs text-marca-700 hover:bg-marca-50"
                  >
                    Cuenta
                  </Link>
                )}
              </li>
            ))}
          </ul>
          <Paginador pagina={enPantalla.pagina} total={enPantalla.total} />
        </>
      )}
    </div>
  )
}
