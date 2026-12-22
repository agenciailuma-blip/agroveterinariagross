import { QueryClient, QueryObserver } from '@tanstack/react-query'
import { describe, expect, it } from 'vitest'
import { olvidarLoConsultado } from '@/auth/olvidar'

/** Una pantalla abierta que consulta `stock`, y algo consultado antes que ya no se ve. */
async function conPantallaAbierta() {
  const qc = new QueryClient({ defaultOptions: { queries: { staleTime: 60_000 } } })
  const base = { respuesta: [60] as (number | null)[], pedidos: 0 }
  const opciones = {
    queryKey: ['stock'],
    queryFn: async () => {
      base.pedidos++
      return base.respuesta
    },
  }
  qc.setQueryData(['envase', 'p1'], { costo: 60 })
  const pantalla = new QueryObserver(qc, opciones)
  const cerrar = pantalla.subscribe(() => {})
  await qc.fetchQuery(opciones)
  expect(qc.getQueryData(['stock'])).toEqual([60])
  return { qc, base, opciones, pantalla, cerrar }
}

const unRato = () => new Promise((r) => setTimeout(r, 20))

describe('lo consultado por una persona no le queda a la siguiente', () => {
  it('al cerrar sesión no vuelve a pedir nada, y quien entra recibe lo suyo', async () => {
    const { qc, base, opciones, cerrar } = await conPantallaAbierta()
    const antes = base.pedidos
    base.respuesta = [] // Lo que contesta la base sin sesión.
    olvidarLoConsultado(qc, false)
    await unRato()
    cerrar()
    expect(base.pedidos).toBe(antes)
    expect(qc.getQueryCache().getAll()).toHaveLength(0)

    base.respuesta = [null]
    olvidarLoConsultado(qc, true)
    expect(await qc.fetchQuery(opciones)).toEqual([null])
  })

  it('si pasa directo de una persona a otra, la pantalla se vuelve a pedir', async () => {
    const { qc, base, pantalla, cerrar } = await conPantallaAbierta()
    base.respuesta = [null]
    olvidarLoConsultado(qc, true)
    expect(qc.getQueryData(['envase', 'p1'])).toBeUndefined()
    expect(qc.getQueryData(['stock'])).toBeUndefined()
    await unRato()
    expect(pantalla.getCurrentResult().data).toEqual([null])
    cerrar()
  })
})
