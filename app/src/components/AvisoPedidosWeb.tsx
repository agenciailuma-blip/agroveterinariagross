import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import { useSync } from '@/lib/local/SyncProvider'
import { listarPedidos } from '@/lib/api/pedidos'
import {
  avisaEnEstaPc,
  guardarAvisaEnEstaPc,
  guardarVistos,
  paraAvisar,
  porPreparar,
  sonarAviso,
  sumarVistos,
  vistosEnEstaPc,
} from '@/lib/avisoPedidosWeb'
import { moneda } from '@/lib/tipos'

/*
  La campanita de los pedidos web y el cartel que salta cuando entra uno
  (pedido de Lucas, 09/12). La campanita la ve quien atiende los pedidos;
  el cartel con sonido, sólo en las PC que lo tengan prendido (se prende
  desde la misma campanita). Ver lib/avisoPedidosWeb.ts.

  Usa la misma consulta que la pantalla Pedidos web (misma clave): no
  suma viajes al servidor.
*/

const CAMPANA =
  'M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0'

const hora = (iso: string) =>
  new Date(iso).toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', hour12: false })

function useAvisoPedidosWeb() {
  const { tienePermiso } = useAuth()
  const puede = tienePermiso('tienda.pedidos')
  // El mismo dato de conexión que el indicador de arriba: se actualiza solo al cortarse o volver.
  const { enLinea } = useSync()
  const pedidos = useQuery({
    queryKey: ['pedidos-web', 'por_preparar'],
    queryFn: () => listarPedidos('por_preparar'),
    enabled: puede && enLinea,
    refetchInterval: 60_000,
    retry: false,
  })
  // Sin conexión o con la consulta en error, la campanita no puede decir «no hay pedidos».
  const sinDatos = puede && (!enLinea || pedidos.isError)
  return { puede, pedidos: pedidos.data ?? [], sinDatos, cargado: pedidos.data !== undefined }
}

export function AvisoPedidosWeb() {
  const { puede, pedidos, sinDatos, cargado } = useAvisoPedidosWeb()
  const navigate = useNavigate()
  const [abierto, setAbierto] = useState(false)
  const [activo, setActivo] = useState(avisaEnEstaPc)
  const [vistos, setVistos] = useState(vistosEnEstaPc)
  const caja = useRef<HTMLDivElement>(null)
  const sonados = useRef(new Set<string>())
  // Lo que tenía el foco cuando saltó el cartel (el buscador de la venta), para devolvérselo al cerrar.
  const focoAnterior = useRef<HTMLElement | null>(null)
  const saltoEn = useRef(0)
  const despues = useRef<HTMLButtonElement>(null)

  const esperando = porPreparar(pedidos)
  const nuevos = activo ? paraAvisar(pedidos, new Set(vistos)) : []
  const primero = nuevos[0] ?? null

  // Suena una vez por tanda de pedidos nuevos, al aparecer el cartel.
  const idsNuevos = nuevos.map((p) => p.id).join(',')
  useEffect(() => {
    const ids = idsNuevos ? idsNuevos.split(',') : []
    if (!ids.some((id) => !sonados.current.has(id))) return
    for (const id of ids) sonados.current.add(id)
    sonarAviso()
  }, [idsNuevos])

  const hayCartel = !!primero
  useEffect(() => {
    if (!hayCartel) return
    // Primero se guarda el foco de antes y recién después lo toma «Después» (con autoFocus llegaba tarde).
    focoAnterior.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    saltoEn.current = Date.now()
    despues.current?.focus()
    return () => {
      focoAnterior.current?.focus()
    }
  }, [hayCartel])

  useEffect(() => {
    if (!abierto) return
    const cerrar = (e: MouseEvent) => {
      if (caja.current && !caja.current.contains(e.target as Node)) setAbierto(false)
    }
    const conEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAbierto(false)
    }
    document.addEventListener('mousedown', cerrar)
    document.addEventListener('keydown', conEscape)
    return () => {
      document.removeEventListener('mousedown', cerrar)
      document.removeEventListener('keydown', conEscape)
    }
  }, [abierto])

  if (!puede) return null

  function marcarVistos(ids: string[]) {
    const v = sumarVistos(vistos, ids)
    setVistos(v)
    guardarVistos(v)
  }

  function alternarActivo() {
    const ahora = !activo
    // Al prenderlo, lo que ya estaba esperando queda en la campanita: el cartel es para lo que entra de acá en más.
    if (ahora) marcarVistos(esperando.map((p) => p.id))
    setActivo(ahora)
    guardarAvisaEnEstaPc(ahora)
  }

  function ver(id: string | null) {
    setAbierto(false)
    navigate(id ? `/pedidos?pedido=${encodeURIComponent(id)}` : '/pedidos')
  }

  return (
    <>
      <div ref={caja} className="relative">
        <button
          onClick={() => setAbierto((a) => !a)}
          aria-label={esperando.length ? `Pedidos web: ${esperando.length} por preparar` : 'Pedidos web'}
          aria-expanded={abierto}
          title="Pedidos web"
          className={`relative rounded-lg p-2 transition-colors hover:bg-piedra-100 ${
            esperando.length ? 'text-marca-700' : 'text-piedra-500'
          }`}
        >
          <svg className="size-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden>
            <path strokeLinecap="round" strokeLinejoin="round" d={CAMPANA} />
          </svg>
          {esperando.length === 0 && sinDatos && (
            <span className="absolute top-1 right-1 size-2.5 rounded-full bg-amber-500" aria-hidden />
          )}
          {esperando.length > 0 && (
            <span className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-xs leading-5 font-semibold text-white tabular-nums">
              {esperando.length}
            </span>
          )}
        </button>

        {abierto && (
          // En el teléfono la campanita queda a mitad del renglón: la lista va de borde a borde.
          <div className="fixed inset-x-3 top-14 z-30 rounded-xl bg-white shadow-lg ring-1 ring-borde sm:absolute sm:inset-x-auto sm:top-auto sm:right-0 sm:mt-2 sm:w-80">
            <div className="border-b border-borde px-4 py-3">
              <p className="text-sm font-semibold text-tinta">Pedidos web por preparar</p>
            </div>
            {sinDatos && (
              <p className="border-b border-borde bg-amber-50 px-4 py-2.5 text-sm text-amber-900">
                No se pueden ver los pedidos ahora. Revisá la conexión.
              </p>
            )}
            {esperando.length === 0 ? (
              !sinDatos && <p className="px-4 py-4 text-sm text-piedra-500">No hay pedidos esperando.</p>
            ) : (
              <ul className="divide-y divide-borde">
                {esperando.slice(0, 8).map((p) => (
                  <li key={p.id}>
                    <button
                      onClick={() => ver(p.id)}
                      className="flex w-full items-start justify-between gap-3 px-4 py-2.5 text-left hover:bg-piedra-50"
                    >
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-tinta">{p.cliente_nombre || 'Sin nombre'}</span>
                        <span className="block text-xs text-piedra-500">
                          {p.numero} · {hora(p.recibido_en)} · {p.entrega === 'envio' ? 'Envío' : 'Retira'}
                        </span>
                      </span>
                      <span className="shrink-0 text-sm font-medium text-tinta tabular-nums">{moneda.format(p.total)}</span>
                    </button>
                  </li>
                ))}
                {esperando.length > 8 && (
                  <li className="px-4 py-2.5 text-sm text-piedra-600">Y {esperando.length - 8} más en Pedidos web.</li>
                )}
              </ul>
            )}
            <div className="space-y-2 border-t border-borde px-4 py-3">
              <button onClick={() => ver(null)} className="text-sm font-medium text-marca-700 hover:underline">
                Ir a Pedidos web
              </button>
              <label className="flex items-center gap-2 text-sm text-tinta">
                <input
                  type="checkbox"
                  checked={activo}
                  // Hasta tener la lista no se sabe qué ya estaba esperando: prenderlo antes haría saltar todo.
                  disabled={!cargado && !activo}
                  onChange={alternarActivo}
                  className="size-4 rounded border-borde text-marca-700 focus:ring-marca-500"
                />
                Avisar en esta PC con cartel y sonido
              </label>
            </div>
          </div>
        )}
      </div>

      {primero && (
        /*
          Salta solo, en medio de cualquier pantalla: el foco va a «Después»,
          que no cambia de pantalla, para que el Enter del lector de códigos
          no saque a nadie de una venta. Escape es «Después».
        */
        <div
          className="fixed inset-0 z-[60] grid place-items-center bg-tinta/40 p-4 backdrop-blur-[2px]"
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="aviso-pedido-titulo"
          onKeyDown={(e) => {
            if (e.key === 'Escape') marcarVistos(nuevos.map((p) => p.id))
            // El Enter del lector de códigos que venía escaneando no cierra el cartel antes de que se lea.
            if (e.key === 'Enter' && Date.now() - saltoEn.current < 1500) e.preventDefault()
          }}
        >
          <div className="w-full max-w-md rounded-xl bg-white p-5 shadow-lg ring-1 ring-borde">
            <div className="mb-3 flex items-center gap-3">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-marca-100 text-marca-700">
                <svg className="size-6" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden>
                  <path strokeLinecap="round" strokeLinejoin="round" d={CAMPANA} />
                </svg>
              </span>
              <h2 id="aviso-pedido-titulo" className="text-lg font-semibold text-tinta">
                Entró un pedido web
              </h2>
            </div>
            <p className="text-base font-medium text-tinta">{primero.cliente_nombre || 'Sin nombre'}</p>
            <p className="text-sm text-piedra-600">
              {primero.numero} · {primero.entrega === 'envio' ? 'Con envío' : 'Retira en el local'}
            </p>
            <p className="mt-2 text-2xl font-semibold text-marca-700 tabular-nums">{moneda.format(primero.total)}</p>
            {nuevos.length > 1 && (
              <p className="mt-2 text-sm text-piedra-600">
                Y {nuevos.length - 1} pedido{nuevos.length > 2 ? 's' : ''} más.
              </p>
            )}
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                onClick={() => {
                  marcarVistos(nuevos.map((p) => p.id))
                  ver(nuevos.length > 1 ? null : primero.id)
                }}
                className="flex-1 rounded-lg bg-marca-700 px-3.5 py-2 text-sm font-medium text-white hover:bg-marca-800"
              >
                {nuevos.length > 1 ? 'Ver los pedidos' : 'Ver pedido'}
              </button>
              <button
                ref={despues}
                onClick={() => marcarVistos(nuevos.map((p) => p.id))}
                className="rounded-lg px-3.5 py-2 text-sm font-medium text-piedra-600 hover:bg-piedra-100"
              >
                Después
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
