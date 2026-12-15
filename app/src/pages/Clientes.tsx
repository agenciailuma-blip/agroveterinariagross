import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/auth/AuthProvider'
import {
  CLIENTE_NUEVO,
  guardarCliente,
  listarClientes,
  obtenerCliente,
  referenciasFiscales,
} from '@/lib/api/clientes'
import type { Cliente } from '@/lib/api/clientes'
import { siguienteCodigo } from '@/lib/api/codigos'
import ClienteEditor from '@/components/ClienteEditor'
import CuentaCorriente from '@/components/CuentaCorriente'
import ListaVencidos from '@/components/ListaVencidos'
import { agruparVencidos, comprobantesVencidos } from '@/lib/api/vencidos'
import { moneda, numero } from '@/lib/tipos'
import { useBotonConAtajo } from '@/lib/atajos'
import { TeclaAtajo } from '@/components/Atajos'
import BotonBajarPlanilla from '@/components/BotonBajarPlanilla'
import { bajarPlanillaDeClientes } from '@/lib/api/planillas'
import EncabezadoOrdenable from '@/components/EncabezadoOrdenable'
import { useOrdenElegido } from '@/lib/useOrden'
import { usePagina, usePaginaEnPantalla } from '@/lib/usePagina'
import Paginador from '@/components/Paginador'

type Pestania = 'datos' | 'cuenta'
/** Todos los clientes, o sólo los que deben algo vencido, con el detalle. */
type Vista = 'todos' | 'vencidos'

export default function Clientes() {
  const botonGuardar = useBotonConAtajo('F10')
  const { tienePermiso } = useAuth()
  const qc = useQueryClient()

  const [texto, setTexto] = useState('')
  const [debounced, setDebounced] = useState('')
  const [soloConDeuda, setSoloConDeuda] = useState(false)
  const [vista, setVista] = useState<Vista>('todos')
  const [seleccionado, setSeleccionado] = useState<string | null>(null)
  const [creando, setCreando] = useState(false)
  const [form, setForm] = useState<Partial<Cliente>>(CLIENTE_NUEVO)
  const [pestania, setPestania] = useState<Pestania>('datos')
  const [error, setError] = useState<string | null>(null)
  const [guardado, setGuardado] = useState(false)
  const busqueda = useRef<HTMLInputElement>(null)

  const puedeCrear = tienePermiso('clientes.crear')
  const puedeEditar = tienePermiso('clientes.editar')
  const puedeCobrar = tienePermiso('cuentacorriente.cobrar')
  const puedeVerCuenta = tienePermiso('cuentacorriente.ver')

  useEffect(() => {
    const t = setTimeout(() => setDebounced(texto.trim()), 250)
    return () => clearTimeout(t)
  }, [texto])

  useEffect(() => {
    busqueda.current?.focus()
  }, [])

  // La base ordena todos y trae de a 50 (reglas 16 y 17).
  const orden = useOrdenElegido('clientes')
  const pagina = usePagina('clientes', [debounced, soloConDeuda, orden.orden])
  const listado = useQuery({
    queryKey: ['clientes', debounced, soloConDeuda, orden.orden, pagina.desde],
    queryFn: () => listarClientes(debounced, soloConDeuda, { desde: pagina.desde, hasta: pagina.hasta, orden: orden.orden }),
    placeholderData: (antes) => antes,
  })

  const vencidos = useQuery({
    queryKey: ['vencidos'],
    queryFn: comprobantesVencidos,
    enabled: vista === 'vencidos',
  })

  const clientesConVencidos = useMemo(() => {
    const todos = agruparVencidos(vencidos.data ?? [])
    const buscado = debounced.toLowerCase()
    return buscado ? todos.filter((c) => c.nombre.toLowerCase().includes(buscado)) : todos
  }, [vencidos.data, debounced])

  const vencidosEnPantalla = usePaginaEnPantalla('clientes-vencidos', clientesConVencidos, [debounced])

  const referencias = useQuery({
    queryKey: ['referencias-fiscales'],
    queryFn: referenciasFiscales,
    staleTime: 10 * 60_000,
  })

  const detalle = useQuery({
    queryKey: ['cliente', seleccionado],
    queryFn: () => obtenerCliente(seleccionado!),
    enabled: !!seleccionado,
  })

  useEffect(() => {
    if (!detalle.data) return
    setForm(detalle.data.cliente)
    setError(null)
  }, [detalle.data])

  const guardar = useMutation({
    mutationFn: () => guardarCliente(creando ? null : seleccionado, form),
    onSuccess: (id) => {
      setError(null)
      setGuardado(true)
      setTimeout(() => setGuardado(false), 2000)
      qc.invalidateQueries({ queryKey: ['clientes'] })
      qc.invalidateQueries({ queryKey: ['cliente', id] })
      if (creando) {
        setCreando(false)
        setSeleccionado(id)
      }
    },
    onError: (e) => setError(e instanceof Error ? e.message : 'No se pudo guardar.'),
  })

  /*
    Desde un recibo o un cheque se llega con `?c=`: se abre ese cliente en
    su cuenta corriente (auditoría de integralidad, puntos 6 y 7).
  */
  const [params, setParams] = useSearchParams()
  const pedido = params.get('c')
  useEffect(() => {
    if (!pedido) return
    setCreando(false)
    setSeleccionado(pedido)
    setPestania('cuenta')
    setParams({}, { replace: true })
  }, [pedido, setParams])

  function abrir(id: string) {
    setCreando(false)
    setSeleccionado(id)
    // Desde Vencidos se va a cobrar o a mirar la cuenta, no a cambiar datos.
    setPestania(vista === 'vencidos' ? 'cuenta' : 'datos')
  }

  function nuevo() {
    setCreando(true)
    setSeleccionado(null)
    setForm(CLIENTE_NUEVO)
    setPestania('datos')
    setError(null)
    // El código que sigue, como sugerencia. Si mientras llega ya se
    // escribió uno, o se abrió otra ficha, no se pisa nada.
    siguienteCodigo('cliente').then((codigo) => {
      if (!codigo) return
      setForm((f) => (f.codigo || f.id ? f : { ...f, codigo }))
    })
  }

  function cerrar() {
    setSeleccionado(null)
    setCreando(false)
    setForm(CLIENTE_NUEVO)
    setError(null)
    busqueda.current?.focus()
  }

  const abierto = creando || !!seleccionado

  return (
    <div className="flex h-full flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-tinta">Clientes</h1>
          <p className="text-sm text-piedra-500">
            {vista === 'vencidos'
              ? vencidos.data
                ? `${numero.format(clientesConVencidos.length)} con vencidos · ${moneda.format(
                    clientesConVencidos.reduce((t, c) => t + c.total, 0),
                  )}`
                : 'Cargando…'
              : listado.data
                ? `${numero.format(listado.data.total)} en total`
                : 'Cargando…'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {/* Para mirar y de plantilla: se cambia en Excel y se sube con «Importar planilla». */}
          <BotonBajarPlanilla bajar={bajarPlanillaDeClientes} />
          {/* La planilla del día del corte: clientes con lo que debe cada uno. */}
          {puedeEditar && tienePermiso('cuentacorriente.limite') && (
            <Link
              to="/clientes/importar"
              className="rounded-lg px-4 py-2 text-sm font-medium text-marca-700 ring-1 ring-borde hover:bg-marca-50"
            >
              Importar planilla
            </Link>
          )}
          {/* Después de importar: que la condición de cada uno sea la de ARCA. */}
          {puedeEditar && (
            <Link
              to="/clientes/verificar"
              className="rounded-lg px-4 py-2 text-sm font-medium text-marca-700 ring-1 ring-borde hover:bg-marca-50"
            >
              Verificar con ARCA
            </Link>
          )}
          {puedeCrear && (
            <button
              onClick={nuevo}
              className="rounded-lg bg-marca-700 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600"
            >
              Nuevo cliente
            </button>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        {puedeVerCuenta && (
          <div className="flex shrink-0 rounded-lg bg-piedra-100 p-0.5 text-sm">
            {(['todos', 'vencidos'] as Vista[]).map((v) => (
              <button
                key={v}
                onClick={() => setVista(v)}
                className={`rounded-md px-3 py-1.5 font-medium ${
                  vista === v ? 'bg-white text-tinta shadow-sm' : 'text-piedra-500 hover:text-tinta'
                }`}
              >
                {v === 'todos' ? 'Todos' : 'Vencidos'}
              </button>
            ))}
          </div>
        )}
        <div className="relative min-w-0 flex-1 basis-64">
          <svg
            className="pointer-events-none absolute top-1/2 left-3.5 size-5 -translate-y-1/2 text-piedra-400"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.8}
            stroke="currentColor"
            aria-hidden
          >
            <path strokeLinecap="round" strokeLinejoin="round" d="m21 21-4.3-4.3M17 11a6 6 0 11-12 0 6 6 0 0112 0z" />
          </svg>
          <input
            ref={busqueda}
            type="search"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            placeholder="Buscar por nombre, documento o código…"
            className="w-full rounded-xl border border-borde bg-white py-2.5 pr-4 pl-11 text-tinta shadow-sm outline-none focus:border-marca-500 focus:ring-2 focus:ring-marca-500/20"
          />
        </div>
        {vista === 'todos' && (
          <label className="flex cursor-pointer items-center gap-2 text-sm whitespace-nowrap text-piedra-600">
            <input
              type="checkbox"
              checked={soloConDeuda}
              onChange={(e) => setSoloConDeuda(e.target.checked)}
              className="size-4 rounded border-borde text-marca-700 focus:ring-marca-500"
            />
            Sólo con deuda
          </label>
        )}
      </div>

      {/*
        La lista y la ficha, una al lado de la otra desde una pantalla ancha.
        Por debajo, la ficha reemplaza a la lista: al lado no entraba y se
        abría fuera de la pantalla. Cerrarla trae la lista de vuelta.
      */}
      <div className="flex min-h-0 flex-1 gap-4">
        <div
          className={`overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-borde ${
            abierto ? 'hidden w-96 shrink-0 lg:block' : 'flex-1'
          }`}
        >
          <div className="h-full overflow-y-auto">
            {vista === 'vencidos' ? (
              vencidos.isPending ? (
                <p className="px-4 py-12 text-center text-sm text-piedra-400">Buscando…</p>
              ) : vencidos.isError ? (
                <p role="alert" className="px-4 py-12 text-center text-sm text-red-700">
                  {vencidos.error.message}
                </p>
              ) : !clientesConVencidos.length ? (
                <p className="px-4 py-12 text-center text-sm text-piedra-400">
                  {debounced ? 'No hay clientes con vencidos que coincidan.' : 'Nadie debe nada vencido.'}
                </p>
              ) : (
                <>
                  <ListaVencidos clientes={vencidosEnPantalla.filas} seleccionado={seleccionado} onAbrir={abrir} />
                  <Paginador pagina={vencidosEnPantalla.pagina} total={vencidosEnPantalla.total} className="border-t border-borde" />
                </>
              )
            ) : (
              <table className="w-full text-sm">
                <thead className="sticky top-0 border-b border-borde bg-piedra-50 text-left text-xs tracking-wide text-piedra-500 uppercase">
                  <tr>
                    <EncabezadoOrdenable columna="cliente" orden={orden} className="px-4 py-2 font-medium">Cliente</EncabezadoOrdenable>
                    <EncabezadoOrdenable columna="saldo" orden={orden} derecha className="w-32 px-4 py-2 text-right font-medium">Saldo</EncabezadoOrdenable>
                  </tr>
                </thead>
                <tbody className="divide-y divide-piedra-100">
                  {listado.isPending && (
                    <tr>
                      <td className="px-4 py-12 text-center text-piedra-400">Buscando…</td>
                    </tr>
                  )}
                  {!listado.isPending && !listado.data?.filas.length && (
                    <tr>
                      <td className="px-4 py-12 text-center text-piedra-400">
                        {soloConDeuda ? 'Nadie tiene deuda abierta.' : 'No hay clientes que coincidan.'}
                      </td>
                    </tr>
                  )}
                  {(listado.data?.filas ?? []).map((c) => (
                    <tr
                      key={c.id}
                      onClick={() => abrir(c.id)}
                      className={`cursor-pointer ${
                        c.id === seleccionado ? 'bg-marca-50' : 'hover:bg-piedra-50'
                      }`}
                    >
                      <td className="px-4 py-2.5">
                        <p className="font-medium text-tinta">{c.nombre}</p>
                        <p className="text-xs text-piedra-400">
                          {c.numero_documento ?? 'sin documento'}
                          {!c.activo && ' · inactivo'}
                        </p>
                      </td>
                      <td className="w-32 px-4 py-2.5 text-right">
                        {c.cuenta_corriente && (
                          <span
                            className={`text-sm font-medium tabular-nums ${
                              c.saldo > 0 ? 'text-tinta' : c.saldo < 0 ? 'text-verde-700' : 'text-piedra-400'
                            }`}
                          >
                            {moneda.format(c.saldo)}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            {vista !== 'vencidos' && (
              <Paginador pagina={pagina} total={listado.data?.total} cargando={listado.isFetching} className="border-t border-borde" />
            )}
          </div>
        </div>

        {abierto && referencias.data && (
          <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-xl bg-white shadow-sm ring-1 ring-borde">
            <div className="flex items-center justify-between border-b border-borde px-5 py-3">
              <div className="min-w-0">
                <h2 className="truncate font-semibold text-tinta">
                  {creando ? 'Nuevo cliente' : (form.nombre ?? 'Cliente')}
                </h2>
                {!creando && detalle.data && (
                  <p className="text-xs text-piedra-400">
                    {form.cuenta_corriente
                      ? `Cuenta corriente · saldo ${moneda.format(detalle.data.saldo)}`
                      : 'Sin cuenta corriente'}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2">
                {guardado && (
                  <span className="rounded-full bg-verde-100 px-2.5 py-1 text-xs font-medium text-verde-800">
                    Guardado
                  </span>
                )}
                <button
                  onClick={cerrar}
                  className="rounded-lg p-1.5 text-piedra-400 hover:bg-piedra-100 hover:text-piedra-600"
                  aria-label="Cerrar"
                >
                  <svg className="size-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
            </div>

            {!creando && (
              <div className="flex gap-1 border-b border-borde px-5">
                {(['datos', 'cuenta'] as Pestania[]).map((p) => (
                  <button
                    key={p}
                    onClick={() => setPestania(p)}
                    className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium transition-colors ${
                      pestania === p
                        ? 'border-marca-700 text-marca-700'
                        : 'border-transparent text-piedra-500 hover:text-tinta'
                    }`}
                  >
                    {p === 'datos' ? 'Datos' : 'Cuenta corriente'}
                  </button>
                ))}
              </div>
            )}

            <div className="flex-1 overflow-y-auto p-5">
              {detalle.isPending && !creando ? (
                <p className="py-8 text-center text-sm text-piedra-400">Cargando…</p>
              ) : pestania === 'datos' || creando ? (
                <ClienteEditor
                  datos={form}
                  onCambio={setForm}
                  condiciones={referencias.data.condiciones}
                  documentos={referencias.data.documentos}
                  listas={referencias.data.listas}
                  puedeEditar={creando ? puedeCrear : puedeEditar}
                />
              ) : detalle.data ? (
                <CuentaCorriente
                  cliente={detalle.data.cliente}
                  saldo={detalle.data.saldo}
                  puedeCobrar={puedeCobrar}
                  onCambio={() => {
                    qc.invalidateQueries({ queryKey: ['cliente', seleccionado] })
                    qc.invalidateQueries({ queryKey: ['clientes'] })
                    qc.invalidateQueries({ queryKey: ['vencidos'] })
                  }}
                />
              ) : null}
            </div>

            {(pestania === 'datos' || creando) && (
              <div className="border-t border-borde bg-piedra-50 px-5 py-3">
                {error && (
                  <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 ring-1 ring-red-200">
                    {error}
                  </p>
                )}
                <button
                  ref={botonGuardar}
                  onClick={() => guardar.mutate()}
                  disabled={
                    !form.nombre?.trim() ||
                    guardar.isPending ||
                    (creando ? !puedeCrear : !puedeEditar)
                  }
                  className="w-full rounded-lg bg-marca-700 px-4 py-2.5 text-sm font-medium text-white hover:bg-marca-600 disabled:opacity-40"
                >
                  {guardar.isPending ? 'Guardando…' : creando ? 'Crear cliente' : 'Guardar cambios'}
                  {!guardar.isPending && <TeclaAtajo tecla="F10" clara />}
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
