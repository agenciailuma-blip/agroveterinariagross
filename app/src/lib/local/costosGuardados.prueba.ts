import { expect, it } from 'vitest'
import { db } from '@/lib/local/db'
import type { ProductoLocal } from '@/lib/local/db'
import { borrarCostosGuardados } from '@/lib/local/sync'

it('borra de la PC los costos que bajó una versión anterior, y nada más', async () => {
  const producto = (id: string, extra = {}) => ({ id, codigo: id, nombre_interno: `Producto ${id}`, precio_venta: 200, ...extra }) as unknown as ProductoLocal
  await db.producto.clear()
  await db.producto.bulkPut([producto('a', { costo: 60, margen_sobre_costo: 40 }), producto('b', { costo: null }), producto('c')])

  expect(await borrarCostosGuardados()).toBe(2)
  expect(await db.producto.orderBy('id').toArray()).toEqual([producto('a'), producto('b'), producto('c')])
  expect(await borrarCostosGuardados()).toBe(0)
  await db.producto.clear()
})
