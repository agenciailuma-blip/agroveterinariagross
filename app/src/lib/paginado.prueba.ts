import { describe, expect, it } from 'vitest'
import { cantidadDePaginas, filasDePagina, paginaValida, paginasAMostrar, rangoDePagina, textoDeRango } from './paginado'
import { ordenarEnLaBase } from './api/ordenEnLaBase'

describe('cantidadDePaginas', () => {
  it('bordes: 0, 1, 50, 51', () => {
    expect(cantidadDePaginas(0)).toBe(1)
    expect(cantidadDePaginas(1)).toBe(1)
    expect(cantidadDePaginas(50)).toBe(1)
    expect(cantidadDePaginas(51)).toBe(2)
    expect(cantidadDePaginas(2367)).toBe(48)
  })
})

describe('rangoDePagina', () => {
  it('para .range(), con las dos puntas incluidas', () => {
    expect(rangoDePagina(1)).toEqual({ desde: 0, hasta: 49 })
    expect(rangoDePagina(2)).toEqual({ desde: 50, hasta: 99 })
    expect(rangoDePagina(0)).toEqual({ desde: 0, hasta: 49 })
  })
})

describe('paginaValida', () => {
  it('si la lista se achicó, la última que hay', () => {
    expect(paginaValida(5, 120)).toBe(3)
    expect(paginaValida(5, 0)).toBe(1)
    expect(paginaValida(2, 120)).toBe(2)
  })
})

describe('paginasAMostrar', () => {
  it('pocas: todas', () => {
    expect(paginasAMostrar(1, 1)).toEqual([1])
    expect(paginasAMostrar(3, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('en el medio: primera, vecinas y última', () => {
    expect(paginasAMostrar(10, 25)).toEqual([1, '…', 9, 10, 11, '…', 25])
  })
  it('cerca de las puntas, cinco seguidas', () => {
    expect(paginasAMostrar(1, 25)).toEqual([1, 2, 3, 4, 5, '…', 25])
    expect(paginasAMostrar(25, 25)).toEqual([1, '…', 21, 22, 23, 24, 25])
  })
  it('no pone «…» para saltear una sola', () => {
    expect(paginasAMostrar(4, 25)).toEqual([1, 2, 3, 4, 5, '…', 25])
  })
})

describe('textoDeRango', () => {
  it('«51–100 de 1.234»', () => {
    expect(textoDeRango(2, 1234)).toBe('51–100 de 1.234')
    expect(textoDeRango(25, 1234)).toBe('1.201–1.234 de 1.234')
    expect(textoDeRango(1, 0)).toBe('Sin resultados')
  })
})

describe('filasDePagina', () => {
  const filas = Array.from({ length: 120 }, (_, i) => i)
  it('la página pedida', () => {
    expect(filasDePagina(filas, 1)).toHaveLength(50)
    expect(filasDePagina(filas, 3)).toEqual(filas.slice(100))
  })
  it('una página que ya no existe da la última', () => {
    expect(filasDePagina(filas, 9)).toEqual(filas.slice(100))
  })
})

describe('ordenarEnLaBase', () => {
  function consulta() {
    const pedidos: [string, boolean | undefined][] = []
    const q = {
      order(columna: string, o?: { ascending?: boolean }) {
        pedidos.push([columna, o?.ascending])
        return q
      },
    }
    return { q, pedidos }
  }
  it('sin orden elegido, el de la lista', () => {
    const { q, pedidos } = consulta()
    ordenarEnLaBase(q, null, { fecha: 'fecha' }, [['fecha', false], ['id', false]])
    expect(pedidos).toEqual([['fecha', false], ['id', false]])
  })
  it('la columna elegida primero, sin repetirla después', () => {
    const { q, pedidos } = consulta()
    ordenarEnLaBase(q, { columna: 'fecha', sentido: 'asc' }, { fecha: 'fecha' }, [['fecha', false], ['id', false]])
    expect(pedidos).toEqual([['fecha', true], ['id', false]])
  })
  it('varias columnas en cadena', () => {
    const { q, pedidos } = consulta()
    ordenarEnLaBase(q, { columna: 'comprobante', sentido: 'desc' }, { comprobante: ['tipo', 'numero'] }, [['id', true]])
    expect(pedidos).toEqual([['tipo', false], ['numero', false], ['id', true]])
  })
  it('una columna que ya no existe se ignora', () => {
    const { q, pedidos } = consulta()
    ordenarEnLaBase(q, { columna: 'vieja', sentido: 'asc' }, { fecha: 'fecha' }, [['id', true]])
    expect(pedidos).toEqual([['id', true]])
  })
})
