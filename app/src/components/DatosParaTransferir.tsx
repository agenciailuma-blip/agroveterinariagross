import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { guardarValorConfiguracion, obtenerConfiguracion } from '@/lib/api/configuracion'
import { aliasValido, CLAVES_TRANSFERENCIA, cuitValido } from '@/lib/api/novedades'

const claseInput =
  'w-full min-w-0 rounded-lg border border-borde px-2.5 py-1.5 text-sm text-tinta outline-none focus:border-marca-500 focus:ring-2 focus:ring-marca-500/20'

/*
  A dónde transferir (01/12). Lo ve el comprador en el checkout de la
  tienda y en el mail de «recibimos tu pedido» cuando paga con
  transferencia: un solo lugar, para que los dos digan lo mismo.
*/
export default function DatosParaTransferir() {
  const qc = useQueryClient()
  const config = useQuery({
    queryKey: ['configuracion', 'transferencia'],
    queryFn: () => obtenerConfiguracion(Object.values(CLAVES_TRANSFERENCIA)),
  })

  const [titular, setTitular] = useState('')
  const [cuit, setCuit] = useState('')
  const [alias, setAlias] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!config.data) return
    const m = new Map(config.data.map((f) => [f.clave, String(f.valor ?? '')]))
    setTitular(m.get(CLAVES_TRANSFERENCIA.titular) ?? '')
    setCuit(m.get(CLAVES_TRANSFERENCIA.cuit) ?? '')
    setAlias(m.get(CLAVES_TRANSFERENCIA.alias) ?? '')
  }, [config.data])

  const invalido = !cuitValido(cuit) || !aliasValido(alias)

  const guardar = useMutation({
    mutationFn: async () => {
      await guardarValorConfiguracion(CLAVES_TRANSFERENCIA.titular, titular.trim())
      await guardarValorConfiguracion(CLAVES_TRANSFERENCIA.cuit, cuit.trim())
      await guardarValorConfiguracion(CLAVES_TRANSFERENCIA.alias, alias.trim())
    },
    onSuccess: () => {
      setError(null)
      qc.invalidateQueries({ queryKey: ['configuracion', 'transferencia'] })
      setAviso('Guardado')
      setTimeout(() => setAviso(null), 3000)
    },
    onError: (e) => setError(e instanceof Error ? e.message : String(e)),
  })

  return (
    <div className="rounded-xl bg-white p-5 shadow-sm ring-1 ring-borde">
      <h2 className="font-medium text-tinta">Datos para transferir</h2>
      <p className="mt-1 text-sm text-piedra-500">
        Los ve quien compra en la tienda con transferencia: en la página de pago y en el mail del pedido.
      </p>

      {config.isLoading ? (
        <p className="mt-4 text-sm text-piedra-500">Cargando…</p>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-piedra-600">Alias</span>
            <input value={alias} onChange={(e) => setAlias(e.target.value)} placeholder="gross.agro" className={claseInput} />
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-piedra-600">Titular</span>
            <input value={titular} onChange={(e) => setTitular(e.target.value)} maxLength={80} className={claseInput} />
          </label>
          <label className="block min-w-0">
            <span className="mb-1 block text-xs font-medium text-piedra-600">CUIT</span>
            <input
              value={cuit}
              onChange={(e) => setCuit(e.target.value)}
              inputMode="numeric"
              placeholder="30-12345678-9"
              className={claseInput}
            />
          </label>
        </div>
      )}

      {!cuitValido(cuit) && <p className="mt-2 text-xs text-red-600">El CUIT tiene 11 números.</p>}
      {!aliasValido(alias) && (
        <p className="mt-2 text-xs text-red-600">El alias va de 6 a 20 letras, números, puntos o guiones.</p>
      )}
      {!alias.trim() && !config.isLoading && (
        <p className="mt-2 text-xs text-piedra-400">Sin alias, el mail del pedido no lleva los datos para transferir.</p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <button
          type="button"
          disabled={config.isLoading || guardar.isPending || invalido}
          onClick={() => guardar.mutate()}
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
