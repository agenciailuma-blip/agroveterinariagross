import { describe, expect, it } from 'vitest'
import {
  agregarAlModificar,
  agregarLinea,
  catalogoDelCliente,
  cambiarCantidad,
  cambioElPedido,
  cantidadesCorregidas,
  enlaceMapa,
  esCambioNuestro,
  filtrarClientes,
  frenadoPorVencido,
  numeroWhatsapp,
  rutasDe,
  totalDe,
  type ClienteMayorista,
  type LineaPedidoMayorista,
  type ProductoMayorista,
} from '@/lib/api/mayorista'

const producto = (id: string, precio: number): ProductoMayorista => ({
  producto_id: id,
  codigo: id.toUpperCase(),
  nombre: `Producto ${id}`,
  precio,
  stock: null,
  unidades_por_bulto: null,
})

const cliente = (c: Partial<ClienteMayorista>): ClienteMayorista => ({
  id: c.nombre ?? 'x',
  nombre: 'Sin nombre',
  nombre_fantasia: null,
  tipo_documento_id: 99,
  numero_documento: null,
  condicion_iva_id: 5,
  calle: null,
  numero: null,
  localidad: null,
  zona: null,
  ruta: null,
  telefono: null,
  email: null,
  latitud: null,
  longitud: null,
  cuenta_corriente: true,
  saldo: null,
  vencido: null,
  vencimiento_mas_antiguo: null,
  ultimo_pedido_en: null,
  ultimo_pedido_numero: null,
  ...c,
})

describe('armar el pedido', () => {
  it('el mismo producto dos veces suma la cantidad, no repite el renglón', () => {
    let l = agregarLinea([], producto('a', 100), 2)
    l = agregarLinea(l, producto('a', 100), 3)
    expect(l).toHaveLength(1)
    expect(l[0].cantidad).toBe(5)
  })

  it('el precio es el de la lista', () => {
    const [l] = agregarLinea([], producto('a', 1250.5), 1)
    expect(l.precio).toBe(1250.5)
    expect(l.precio_lista).toBe(1250.5)
  })

  it('una cantidad de cero o menos no agrega, y cambiar a cero saca', () => {
    expect(agregarLinea([], producto('a', 1), 0)).toEqual([])
    const l = agregarLinea(agregarLinea([], producto('a', 1), 1), producto('b', 1), 1)
    expect(cambiarCantidad(l, 'a', 0).map((x) => x.producto_id)).toEqual(['b'])
    expect(cambiarCantidad(l, 'b', 4).find((x) => x.producto_id === 'b')?.cantidad).toBe(4)
  })

  it('el total redondea cada renglón al centavo, como la base', () => {
    expect(totalDe([{ cantidad: 3, precio: 0.335 }, { cantidad: 1, precio: 10 }])).toBeCloseTo(11.01, 2)
  })
})

describe('modificar un pedido que ya llegó', () => {
  const renglon = (id: string, cantidad: number, precio: number): LineaPedidoMayorista => ({
    producto_id: id, codigo: id.toUpperCase(), nombre: `Producto ${id}`, cantidad, precio, precio_lista: precio, stock: 10,
  })
  const pedido = { lineas: [renglon('a', 2, 100), renglon('b', 1, 50)], observaciones: null }

  it('lo que ya estaba conserva su precio aunque la lista haya subido', () => {
    const l = agregarAlModificar(pedido.lineas, producto('a', 130), 1, pedido.lineas)
    expect(l.find((x) => x.producto_id === 'a')).toMatchObject({ cantidad: 3, precio: 100 })
  })

  it('sacarlo y volver a ponerlo no le cambia el precio', () => {
    const sin = cambiarCantidad(pedido.lineas, 'a', 0)
    const l = agregarAlModificar(sin, producto('a', 130), 1, pedido.lineas)
    expect(l.find((x) => x.producto_id === 'a')).toMatchObject({ cantidad: 1, precio: 100, precio_lista: 100 })
  })

  it('lo que se agrega va al precio de hoy', () => {
    const l = agregarAlModificar(pedido.lineas, producto('c', 80), 1, pedido.lineas)
    expect(l.find((x) => x.producto_id === 'c')).toMatchObject({ precio: 80, precio_lista: 80 })
  })

  it('sin tocar nada, o en otro orden, no hay cambios que guardar', () => {
    expect(cambioElPedido(pedido, pedido.lineas, '')).toBe(false)
    expect(cambioElPedido(pedido, [...pedido.lineas].reverse(), '  ')).toBe(false)
  })

  it('después de un corte: es lo nuestro sólo si es lo que se mandó y nadie más lo tocó', () => {
    const mandado = { lineas: cambiarCantidad(pedido.lineas, 'a', 5), observaciones: 'Nota' }
    const guardado = { lineas: [renglon('a', 5, 100), renglon('b', 1, 50)], observaciones: 'Nota', revision: 4 }
    expect(esCambioNuestro(3, [mandado], guardado, true)).toBe(true)
    expect(esCambioNuestro(3, [mandado], { ...guardado, revision: 5 }, true)).toBe(false)
    expect(esCambioNuestro(3, [mandado], { ...guardado, lineas: [renglon('a', 6, 100), renglon('b', 1, 50)] }, true)).toBe(false)
    expect(esCambioNuestro(3, [], guardado, true)).toBe(false)
    // La lista subió: sin permiso de precio, el de la base manda y sigue siendo lo nuestro.
    const otroPrecio = { ...guardado, lineas: [renglon('a', 5, 100), renglon('b', 1, 60)] }
    expect(esCambioNuestro(3, [mandado], otroPrecio, false)).toBe(true)
    expect(esCambioNuestro(3, [mandado], otroPrecio, true)).toBe(false)
  })

  it('cantidad, producto cambiado, precio o nota cuentan como cambio', () => {
    expect(cambioElPedido(pedido, cambiarCantidad(pedido.lineas, 'a', 5), '')).toBe(true)
    expect(cambioElPedido(pedido, [pedido.lineas[0], renglon('c', 1, 50)], '')).toBe(true)
    expect(cambioElPedido(pedido, [pedido.lineas[0], { ...pedido.lineas[1], precio: 40 }], '')).toBe(true)
    expect(cambioElPedido(pedido, pedido.lineas, 'Para el jueves')).toBe(true)
  })
})

describe('lo que corrige el depósito', () => {
  const lineas: LineaPedidoMayorista[] = [
    { producto_id: 'a', codigo: 'A', nombre: 'A', cantidad: 3, precio: 1, precio_lista: 1, stock: 5 },
    { producto_id: 'b', codigo: 'B', nombre: 'B', cantidad: 2, precio: 1, precio_lista: 1, stock: 0 },
  ]

  it('se mandan sólo las cantidades que cambiaron', () => {
    expect(cantidadesCorregidas(lineas, { a: 3, b: 0 })).toEqual([{ producto_id: 'b', cantidad: 0 }])
    expect(cantidadesCorregidas(lineas, {})).toEqual([])
  })
})

describe('el cliente con deuda vencida', () => {
  const pedido = { estado: 'confirmado' as const, cliente_vencido: 5000, vencido_autorizado_en: null }

  it('frena el pedido en curso hasta que lo autorizan', () => {
    expect(frenadoPorVencido(pedido)).toBe(true)
    expect(frenadoPorVencido({ ...pedido, estado: 'pendiente' })).toBe(true)
    expect(frenadoPorVencido({ ...pedido, vencido_autorizado_en: '2026-10-29T15:00:00Z' })).toBe(false)
  })

  it('sin vencido, o ya facturado o cancelado, no frena', () => {
    expect(frenadoPorVencido({ ...pedido, cliente_vencido: 0 })).toBe(false)
    expect(frenadoPorVencido({ ...pedido, estado: 'facturado' })).toBe(false)
    expect(frenadoPorVencido({ ...pedido, estado: 'cancelado' })).toBe(false)
  })

  it('quien no ve la deuda no ve el freno: la base frena igual al facturar', () => {
    expect(frenadoPorVencido({ ...pedido, cliente_vencido: null })).toBe(false)
  })
})

describe('el número para WhatsApp', () => {
  it('todas las maneras de cargar el mismo celular llevan al mismo chat', () => {
    for (const t of ['3764 15-123456', '03764-15123456', '+54 9 3764 123456', '3764123456', '54 3764 123456']) {
      expect(numeroWhatsapp(t), t).toBe('5493764123456')
    }
  })

  it('un número que no se entiende no da enlace', () => {
    expect(numeroWhatsapp('123')).toBeNull()
    expect(numeroWhatsapp(null)).toBeNull()
  })
})

describe('el mapa', () => {
  it('con la ubicación guardada, va al punto exacto', () => {
    expect(enlaceMapa({ latitud: -27.48, longitud: -55.12, calle: 'X', numero: '1', localidad: 'Oberá' })).toContain(
      '-27.48,-55.12',
    )
  })

  it('sin ubicación, busca el domicilio; sin domicilio, no hay mapa', () => {
    expect(enlaceMapa({ latitud: null, longitud: null, calle: 'Sarmiento', numero: '120', localidad: 'Oberá' })).toContain(
      encodeURIComponent('Sarmiento 120 Oberá Misiones'),
    )
    expect(enlaceMapa({ latitud: null, longitud: null, calle: null, numero: null, localidad: 'Oberá' })).toBeNull()
  })
})

describe('buscar entre los clientes', () => {
  const clientes = [
    cliente({ nombre: 'Agro San José', localidad: 'Oberá', ruta: 'Ruta 14', vencido: 5000 }),
    cliente({ nombre: 'Forrajería López', localidad: 'Campo Viera', ruta: 'Ruta 14' }),
    cliente({ nombre: 'El Tractor', localidad: 'Apóstoles', ruta: 'Ruta 12' }),
  ]

  it('sin acentos y por cualquier dato', () => {
    expect(filtrarClientes(clientes, { texto: 'obera', ruta: '', soloConVencido: false }).map((c) => c.nombre)).toEqual([
      'Agro San José',
    ])
    expect(filtrarClientes(clientes, { texto: 'lopez viera', ruta: '', soloConVencido: false })).toHaveLength(1)
  })

  it('por ruta, y sólo los que tienen algo vencido', () => {
    expect(filtrarClientes(clientes, { texto: '', ruta: 'Ruta 14', soloConVencido: false })).toHaveLength(2)
    expect(filtrarClientes(clientes, { texto: '', ruta: '', soloConVencido: true }).map((c) => c.nombre)).toEqual([
      'Agro San José',
    ])
  })

  it('las rutas, una vez cada una y en orden', () => {
    expect(rutasDe(clientes)).toEqual(['Ruta 12', 'Ruta 14'])
  })
})

describe('el catálogo de cada cliente, con su lista', () => {
  const producto = (id: string, lista: string, predeterminada: boolean) => ({
    producto_id: id,
    codigo: id,
    nombre: id,
    precio: 100,
    stock: null,
    unidades_por_bulto: null,
    lista_precio_id: lista,
    predeterminada,
  })
  const catalogo = [producto('a', 'l1', true), producto('a', 'l2', false), producto('b', 'l2', false)]

  it('el cliente ve sólo los productos de su lista', () => {
    expect(catalogoDelCliente(catalogo, { lista_precio_id: 'l2' }).map((p) => p.producto_id)).toEqual(['a', 'b'])
  })
  it('sin lista, la predeterminada', () => {
    expect(catalogoDelCliente(catalogo, { lista_precio_id: null }).map((p) => p.lista_precio_id)).toEqual(['l1'])
  })
  it('una copia vieja del teléfono, sin listas, vale entera', () => {
    const viejo = [{ ...producto('a', '', true), lista_precio_id: undefined }]
    expect(catalogoDelCliente(viejo, { lista_precio_id: 'l2' })).toHaveLength(1)
  })
})
