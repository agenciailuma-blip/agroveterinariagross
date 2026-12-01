import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { guardarValorConfiguracion, obtenerConfiguracion } from '@/lib/api/configuracion'
import {
  CLAVES_NOVEDADES,
  cuponValido,
  diasDesdeTexto,
  enlaceValido,
  guardarDiasDeCategoria,
  listarCategoriasConDias,
  resumenNovedades,
} from '@/lib/api/novedades'

const claseInput =
  'w-full min-w-0 rounded-lg border border-borde px-2.5 py-1.5 text-sm text-tinta outline-none focus:border-marca-500 focus:ring-2 focus:ring-marca-500/20'

/*
  Los mails de novedades (30/11): «se te está por terminar» y «¿cómo te
  fue?», a quien compró y dejó su mail. Arrancan apagados. Los arma el
  servidor cada hora; acá se prenden, se cargan los enlaces y cada cuántos
  días se repone cada categoría (la ficha del producto lo puede cambiar).
*/
export default function MailsDeNovedades() {
  const qc = useQueryClient()
  const claves = Object.values(CLAVES_NOVEDADES)

  const config = useQuery({
    queryKey: ['configuracion', 'novedades'],
    queryFn: () => obtenerConfiguracion(claves),
  })
  const categorias = useQuery({ queryKey: ['categorias', 'reposicion'], queryFn: listarCategoriasConDias })
  const resumen = useQuery({ queryKey: ['novedades', 'resumen'], queryFn: resumenNovedades })

  const porClave = new Map((config.data ?? []).map((f) => [f.clave, String(f.valor ?? '')]))
  const activo = porClave.get(CLAVES_NOVEDADES.activo) === 'true'

  const [resena, setResena] = useState('')
  const [tienda, setTienda] = useState('')
  const [cupon, setCupon] = useState('')
  const [dias, setDias] = useState<Record<string, string>>({})
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!config.data) return
    const m = new Map(config.data.map((f) => [f.clave, String(f.valor ?? '')]))
    setResena(m.get(CLAVES_NOVEDADES.enlaceResena) ?? '')
    setTienda(m.get(CLAVES_NOVEDADES.enlaceTienda) ?? '')
    setCupon(m.get(CLAVES_NOVEDADES.cuponBienvenida) ?? '')
  }, [config.data])

  useEffect(() => {
    if (!categorias.data) return
    setDias(Object.fromEntries(categorias.data.map((c) => [c.id, c.dias_reposicion == null ? '' : String(c.dias_reposicion)])))
  }, [categorias.data])

  const prender = useMutation({
    mutationFn: (valor: boolean) => guardarValorConfiguracion(CLAVES_NOVEDADES.activo, valor),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['configuracion', 'novedades'] }),
  })

  const diasInvalidos = Object.values(dias).some((t) => diasDesdeTexto(t) === 'invalido')
  const enlacesInvalidos = !enlaceValido(resena) || !enlaceValido(tienda) || !cuponValido(cupon)

  const guardar = useMutation({
    mutationFn: async () => {
      await guardarValorConfiguracion(CLAVES_NOVEDADES.enlaceResena, resena.trim())
      await guardarValorConfiguracion(CLAVES_NOVEDADES.enlaceTienda, tienda.trim())
      await guardarValorConfiguracion(CLAVES_NOVEDADES.cuponBienvenida, cupon.trim().toUpperCase())
      for (const c of categorias.data ?? []) {
        const nuevo = diasDesdeTexto(dias[c.id] ?? '')
        if (nuevo === 'invalido' || nuevo === c.dias_reposicion) continue
        await guardarDiasDeCategoria(c.id, nuevo)
      }
    },
    onSuccess: () => {
      setError(null)
      qc.invalidateQueries({ queryKey: ['configuracion', 'novedades'] })
      qc.invalidateQueries({ queryKey: ['categorias', 'reposicion'] })
      setAviso('Guardado')
      setTimeout(() => setAviso(null), 3000)
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  })

  const cargando = config.isLoading || categorias.isLoading

  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-borde">
      <h2 className="font-medium text-tinta">Mails de novedades</h2>
      <p className="mt-1 text-sm text-piedra-500">
        «Se te está por terminar», «¿Cómo te fue?», la bienvenida de la tienda, el carrito abandonado y
        «¿Te sigue interesando?». Cada uno trae el enlace para darse de baja. Los mails de los pedidos,
        las facturas y las cuentas de la tienda no dependen de esto.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={activo}
          disabled={config.isLoading || prender.isPending}
          onClick={() => prender.mutate(!activo)}
          className="group flex items-center gap-3 rounded-lg py-1 text-left text-sm font-medium text-tinta focus-visible:ring-2 focus-visible:ring-marca-500/40 focus-visible:outline-none disabled:opacity-50"
        >
          <span
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors ${
              activo ? 'bg-marca-700' : 'bg-piedra-300'
            }`}
          >
            <span
              className={`inline-block size-5 rounded-full bg-white shadow transition-transform ${
                activo ? 'translate-x-5.5' : 'translate-x-0.5'
              }`}
            />
          </span>
          {activo ? 'Prendidos' : 'Apagados: no sale ninguno'}
        </button>
        {prender.isError && <span className="text-xs text-red-600">No se pudo guardar. Probá de nuevo.</span>}
        {resumen.data && (
          <span className="text-xs text-piedra-500">
            {resumen.data.enviados30} enviados en 30 días · {resumen.data.bajas} dados de baja en total
          </span>
        )}
      </div>

      {cargando ? (
        <p className="mt-4 text-sm text-piedra-500">Cargando…</p>
      ) : (
        <div className="mt-4 space-y-4">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-piedra-600">Enlace para dejar una reseña</span>
            <input
              type="url"
              inputMode="url"
              value={resena}
              onChange={(e) => setResena(e.target.value)}
              placeholder="https://g.page/r/…"
              className={claseInput}
            />
            <span className="mt-1 block text-xs text-piedra-400">Sin enlace no sale el «¿Cómo te fue?».</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-piedra-600">Enlace de la tienda</span>
            <input
              type="url"
              inputMode="url"
              value={tienda}
              onChange={(e) => setTienda(e.target.value)}
              placeholder="https://…"
              className={claseInput}
            />
            <span className="mt-1 block text-xs text-piedra-400">El botón «Pedilo en la tienda». Vacío: sin botón.</span>
          </label>
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-piedra-600">Cupón de bienvenida</span>
            <input
              value={cupon}
              onChange={(e) => setCupon(e.target.value)}
              maxLength={40}
              placeholder="BIENVENIDA10"
              className={claseInput}
            />
            <span className="mt-1 block text-xs text-piedra-400">
              El mismo que creó la tienda. Vacío: la bienvenida sale sin cupón.
            </span>
          </label>
          {(!enlaceValido(resena) || !enlaceValido(tienda)) && (
            <p className="text-xs text-red-600">Los enlaces tienen que empezar con https://</p>
          )}
          {!cuponValido(cupon) && (
            <p className="text-xs text-red-600">El cupón va con letras, números, guion o guion bajo.</p>
          )}

          <div>
            <p className="mb-1 text-xs font-medium text-piedra-600">Cada cuántos días se repone</p>
            <p className="mb-2 text-xs text-piedra-400">
              Vacío: sin recordatorio. Un producto puede tener sus propios días en su ficha. Los con receta y
              los fitosanitarios nunca van.
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(categorias.data ?? []).map((c) => (
                <label key={c.id} className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm text-tinta">{c.nombre}</span>
                  <input
                    type="number"
                    step="1"
                    min="1"
                    max="730"
                    value={dias[c.id] ?? ''}
                    onChange={(e) => setDias((d) => ({ ...d, [c.id]: e.target.value }))}
                    placeholder="—"
                    aria-label={`Días de reposición de ${c.nombre}`}
                    className="w-20 shrink-0 rounded-lg border border-borde px-2.5 py-1.5 text-right text-sm text-tinta tabular-nums outline-none focus:border-marca-500 focus:ring-2 focus:ring-marca-500/20"
                  />
                </label>
              ))}
            </div>
            {diasInvalidos && <p className="mt-1 text-xs text-red-600">Los días van de 1 a 730, sin decimales.</p>}
          </div>
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          onClick={() => guardar.mutate()}
          disabled={cargando || guardar.isPending || diasInvalidos || enlacesInvalidos}
          className="rounded-lg bg-marca-700 px-4 py-2 text-sm font-medium text-white hover:bg-marca-600 disabled:opacity-40"
        >
          {guardar.isPending ? 'Guardando…' : 'Guardar'}
        </button>
        {aviso && (
          <span className="rounded-full bg-verde-100 px-3 py-1 text-xs font-medium text-verde-800 ring-1 ring-verde-200">
            {aviso}
          </span>
        )}
        {error && <span className="text-xs text-red-600">{error}</span>}
      </div>
    </div>
  )
}
