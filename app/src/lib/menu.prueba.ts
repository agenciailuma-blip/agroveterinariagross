import { describe, expect, it } from 'vitest'
import { SECCIONES, destinoDe, pestanasVisibles, seccionDe } from '@/lib/menu'
import type { Contexto } from '@/lib/menu'

const seccion = (id: string) => SECCIONES.find((s) => s.id === id)!

const todo: Contexto = { tienePermiso: () => true, variosDepositos: true }
const con = (permisos: string[], variosDepositos = false): Contexto => ({
  tienePermiso: (p) => permisos.includes(p),
  variosDepositos,
})

describe('a qué sección pertenece cada dirección', () => {
  it('cada pestaña, a la suya', () => {
    expect(seccionDe('/caja')?.seccion.id).toBe('ventas')
    expect(seccionDe('/inventario')?.seccion.id).toBe('stock')
    expect(seccionDe('/no-fiscales')?.seccion.id).toBe('comprobantes')
  })

  it('gana la dirección más larga: Cuentas proveedores no es Proveedores', () => {
    expect(seccionDe('/proveedores/cuentas')?.pestana.etiqueta).toBe('Cuentas proveedores')
    expect(seccionDe('/proveedores')?.pestana.etiqueta).toBe('Proveedores')
  })

  it('Costos es una pestaña de Compras, y no se confunde con Compras', () => {
    expect(seccionDe('/compras/costos')?.pestana.etiqueta).toBe('Costos')
    expect(seccionDe('/compras')?.pestana.etiqueta).toBe('Compras')
  })

  it('Órdenes internas es una pestaña de Compras', () => {
    expect(seccionDe('/compras/ordenes')?.pestana.etiqueta).toBe('Órdenes internas')
  })

  it('Pedidos es una pestaña de Compras', () => {
    expect(seccionDe('/compras/pedidos')?.pestana.etiqueta).toBe('Pedidos')
    expect(seccionDe('/compras/pedidos')?.seccion.id).toBe('compras')
  })

  it('Avisos es una pestaña de Stock, y no se confunde con Stock', () => {
    expect(seccionDe('/stock/avisos')?.pestana.etiqueta).toBe('Avisos')
    expect(seccionDe('/stock')?.pestana.etiqueta).toBe('Stock')
  })

  it('las pantallas de adentro siguen en su sección', () => {
    expect(seccionDe('/productos/importar')?.seccion.id).toBe('productos')
    expect(seccionDe('/proveedores/cuentas/importar')?.pestana.etiqueta).toBe('Cuentas proveedores')
    expect(seccionDe('/clientes/importar')?.seccion.id).toBe('clientes')
  })

  it('sin Inicio para Vendedor y Cajero; el resto lo sigue viendo', () => {
    expect(pestanasVisibles(seccion('inicio'), { ...todo, sinInicio: true })).toEqual([])
    expect(destinoDe(seccion('inicio'), { ...todo, sinInicio: true }, null)).toBeNull()
    expect(destinoDe(seccion('inicio'), todo, null)).toBe('/')
  })

  it('el Inicio, sólo con la dirección exacta', () => {
    expect(seccionDe('/')?.seccion.id).toBe('inicio')
    expect(seccionDe('/algo-que-no-existe')).toBeNull()
  })

  it('una dirección que empieza igual no se confunde: /stockeo no es Stock', () => {
    expect(seccionDe('/stockeo')).toBeNull()
  })

  it('ninguna dirección está en dos secciones', () => {
    const direcciones = SECCIONES.flatMap((s) => s.pestanas.map((p) => p.a))
    expect(new Set(direcciones).size).toBe(direcciones.length)
  })
})

describe('las pestañas que se ven', () => {
  it('un vendedor ve Ventas con una sola: el mostrador', () => {
    const vendedor = con(['ventas.crear'])
    expect(pestanasVisibles(seccion('ventas'), vendedor).map((p) => p.etiqueta)).toEqual(['Mostrador'])
  })

  it('Transferencias, sólo con más de un depósito', () => {
    const sinSegundo = { ...todo, variosDepositos: false }
    expect(pestanasVisibles(seccion('stock'), sinSegundo).map((p) => p.etiqueta)).toEqual([
      'Stock',
      'Avisos',
      'Inventario',
      'Entradas y salidas',
    ])
    expect(pestanasVisibles(seccion('stock'), todo)).toHaveLength(5)
  })

  it('Entradas y salidas, sólo para quien puede registrarlas', () => {
    const soloVer = con(['stock.ver'])
    expect(pestanasVisibles(seccion('stock'), soloVer).map((p) => p.etiqueta)).not.toContain('Entradas y salidas')
  })

  it('Tesorería la ve quien maneja la cartera; el cajero recibe cheques pero no la ve', () => {
    expect(pestanasVisibles(seccion('tesoreria'), con(['cheques.ver'])).map((p) => p.etiqueta)).toEqual([
      'Cheques',
      'Calendario',
    ])
    expect(pestanasVisibles(seccion('tesoreria'), con(['ventas.cobrar', 'cuentacorriente.cobrar']))).toEqual([])
    expect(seccionDe('/calendario')?.seccion.id).toBe('tesoreria')
  })

  it('Mayorista: el vendedor de calle ve pedidos, clientes y cobros, no la lista de precios', () => {
    const vendedorDeCalle = con(['mayorista.vender', 'mayorista.clientes', 'mayorista.ver_stock', 'mayorista.cobrar'])
    expect(pestanasVisibles(seccion('mayorista'), vendedorDeCalle).map((p) => p.etiqueta)).toEqual([
      'Pedidos',
      'Clientes',
      'Cobros',
    ])
    // Y ninguna otra sección, salvo el inicio.
    const otras = SECCIONES.filter((s) => s.id !== 'mayorista' && s.id !== 'inicio')
    expect(otras.flatMap((s) => pestanasVisibles(s, vendedorDeCalle))).toEqual([])
  })

  it('Mayorista: el local la ve con atender, sin ser vendedor de calle', () => {
    expect(pestanasVisibles(seccion('mayorista'), con(['mayorista.atender'])).map((p) => p.etiqueta)).toEqual([
      'Pedidos',
      'Clientes',
      'Cobros',
      'Estadísticas',
    ])
    // Las estadísticas muestran la deuda de todos: el vendedor de calle no las ve.
    expect(pestanasVisibles(seccion('mayorista'), con(['mayorista.vender'])).map((p) => p.etiqueta)).not.toContain(
      'Estadísticas',
    )
    expect(seccionDe('/mayorista/lista')?.pestana.etiqueta).toBe('Listas de precios')
    expect(seccionDe('/mayorista')?.pestana.etiqueta).toBe('Pedidos')
  })

  it('el registro de recibos lo ve quien ve o cobra cuentas, no el vendedor de calle', () => {
    expect(pestanasVisibles(seccion('clientes'), con(['cuentacorriente.cobrar'])).map((p) => p.etiqueta)).toEqual([
      'Recibos',
    ])
    expect(pestanasVisibles(seccion('clientes'), con(['mayorista.cobrar']))).toEqual([])
    expect(seccionDe('/recibos')?.seccion.id).toBe('clientes')
  })

  it('sin ningún permiso de la sección, la sección no tiene pestañas', () => {
    expect(pestanasVisibles(seccion('administracion'), con(['ventas.crear']))).toEqual([])
  })
})

describe('adónde lleva tocar una sección', () => {
  it('a la última pestaña usada en esta computadora', () => {
    expect(destinoDe(seccion('ventas'), todo, '/caja')).toBe('/caja')
  })

  it('sin una última, a la primera', () => {
    expect(destinoDe(seccion('ventas'), todo, null)).toBe('/ventas')
  })

  it('si la última ya no se puede ver, a la primera que sí', () => {
    // Transferencias quedó guardada, pero se dio de baja el segundo depósito.
    expect(destinoDe(seccion('stock'), { ...todo, variosDepositos: false }, '/transferencias')).toBe('/stock')
    // Un cajero que usó la caja, y ahora entra un vendedor en la misma PC.
    expect(destinoDe(seccion('ventas'), con(['ventas.crear']), '/caja')).toBe('/ventas')
  })

  it('sin permiso para nada de la sección, a ningún lado', () => {
    expect(destinoDe(seccion('administracion'), con([]), null)).toBeNull()
  })
})
