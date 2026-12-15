import { describe, expect, it, vi } from 'vitest'

// La consulta local importa la base del navegador; acá alcanza con la cuenta.
vi.mock('@/lib/local/db', () => ({ db: {}, normalizar: (t: string) => t }))
vi.mock('@/lib/supabase', () => ({ supabase: {} }))

import { armarArbol, conTotales, explicarErrorDeCategoria, idsDentroDe, posiblesMadres } from '@/lib/api/categorias'
import { avisoDeCategoria } from '@/lib/local/consultas'
import type { UmbralLocal } from '@/lib/local/db'

/*
  El árbol de categorías tal como lo ve la pantalla. Las reglas de fondo
  —nombre repetido, dos niveles, quitar sólo una vacía— las hace la base
  (`guardar_categoria`, `quitar_categoria`); acá, cómo se arma y se
  recorre el árbol, y qué se le dice al mostrador cuando algo falla.
*/

const cat = (id: string, nombre: string, padre_id: string | null, orden: number, productos = 0) => ({
  id,
  nombre,
  padre_id,
  orden,
  productos,
})

const lista = [
  cat('far', 'Farmacia', null, 10, 169),
  cat('ali', 'Alimentos', null, 20, 200),
  cat('hum', 'Alimento húmedo', 'ali', 20, 9),
  cat('sec', 'Alimento seco', 'ali', 10, 40),
  cat('var', 'Varios', null, 0, 10),
]

describe('el árbol de categorías', () => {
  it('cada subcategoría va debajo de su madre, en el orden de su nivel', () => {
    expect(armarArbol(lista).map((c) => c.ruta)).toEqual([
      'Varios',
      'Farmacia',
      'Alimentos',
      'Alimentos › Alimento seco',
      'Alimentos › Alimento húmedo',
    ])
  })

  it('a igual orden, por nombre', () => {
    const iguales = [cat('b', 'Bolsas', null, 0), cat('a', 'Accesorios', null, 0)]
    expect(armarArbol(iguales).map((c) => c.nombre)).toEqual(['Accesorios', 'Bolsas'])
  })

  it('una subcategoría cuya madre no está se muestra como principal', () => {
    const huerfana = [cat('x', 'Pipetas', 'no-esta', 10)]
    expect(armarArbol(huerfana)).toEqual([expect.objectContaining({ id: 'x', nivel: 0, ruta: 'Pipetas' })])
  })

  it('un ciclo en los datos no cuelga la pantalla', () => {
    const ciclo = [cat('a', 'A', 'b', 0), cat('b', 'B', 'a', 0)]
    expect(() => armarArbol(ciclo)).not.toThrow()
  })

  it('«Alimentos» trae también sus subcategorías', () => {
    expect(idsDentroDe('ali', lista).sort()).toEqual(['ali', 'hum', 'sec'])
    expect(idsDentroDe('far', lista)).toEqual(['far'])
  })

  it('los totales suman lo de las subcategorías', () => {
    const alimentos = conTotales(lista).find((c) => c.id === 'ali')!
    expect(alimentos.productosConSubcategorias).toBe(249)
    expect(alimentos.subcategorias).toBe(2)
    expect(conTotales(lista).find((c) => c.id === 'sec')!.productosConSubcategorias).toBe(40)
  })

  it('sólo las principales pueden tener subcategorías, y nunca ella misma', () => {
    expect(posiblesMadres(lista).map((c) => c.id)).toEqual(['far', 'ali', 'var'])
    expect(posiblesMadres(lista, 'ali').map((c) => c.id)).toEqual(['far', 'var'])
  })
})

describe('lo que se le dice al mostrador', () => {
  it('sin internet, que hace falta conexión', () => {
    expect(explicarErrorDeCategoria({ message: 'TypeError: Failed to fetch' })).toMatch(/Hace falta internet/)
  })

  it('sin permiso, que el usuario no puede editar productos', () => {
    expect(explicarErrorDeCategoria({ message: 'new row violates row-level security policy', code: '42501' })).toMatch(
      /no puede editar productos/,
    )
  })

  it('los mensajes de la base pasan tal cual', () => {
    expect(explicarErrorDeCategoria({ message: 'Ya existe «Alimento seco» dentro de «Alimentos».', code: 'P0001' })).toBe(
      'Ya existe «Alimento seco» dentro de «Alimentos».',
    )
  })
})

describe('el aviso de stock sin conexión', () => {
  const aviso = (categoria_id: string, bajo: number): UmbralLocal =>
    ({ id: categoria_id, ambito: 'categoria', producto_id: null, categoria_id, bajo, critico: 1 }) as unknown as UmbralLocal
  const madres = new Map([['sec', 'ali']])

  it('la subcategoría sin aviso usa el de su madre', () => {
    expect(avisoDeCategoria('sec', [aviso('ali', 8)], madres)?.bajo).toBe(8)
  })

  it('el propio le gana al de la madre', () => {
    expect(avisoDeCategoria('sec', [aviso('ali', 8), aviso('sec', 4)], madres)?.bajo).toBe(4)
  })

  it('sin aviso en ningún nivel, ninguno (va el general)', () => {
    expect(avisoDeCategoria('sec', [], madres)).toBeUndefined()
    expect(avisoDeCategoria(null, [aviso('ali', 8)], madres)).toBeUndefined()
  })
})
