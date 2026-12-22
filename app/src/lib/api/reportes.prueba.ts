import { describe, expect, it } from 'vitest'
import {
  anteriorCompleto,
  barrasDeVentas,
  clientesQueNoVuelven,
  hayHistoriaSuficiente,
  type FrecuenciaDeCliente,
  diasQuieto,
  duracionDelStock,
  periodoAnterior,
  totalDelPeriodo,
  margen,
  masVendidos,
  mercaderiaParada,
  rangoDe,
  SIN_RUBRO,
  valorDelStock,
  valorPor,
  ventasPorCanal,
  ventasDeLaParte,
  listadoDeLaParte,
  ventasPorRubro,
  type LineaVendida,
  type Mercaderia,
  type ProductoEnStock,
  vendidosSinCosto,
  sinCostoAListado,
  quedanSinCosto,
  loQueMasPesa,
  paresQueVanJuntos,
  juntosAListado,
  diasDelPeriodo,
  mapaDelLocal,
  resumenDeMedios,
  filasDeMedios,
  mediosAListado,
  stockParaReponer,
  resumenDePeso,
} from '@/lib/api/reportes'
import { detectarEncabezado, proponerMapeo } from '@/lib/importacion/planilla'

const producto = (o: Partial<ProductoEnStock>): ProductoEnStock => ({
  id: 'x', codigo: '1', nombre: 'Producto', categoria: null, rubro_arca_id: null, proveedor: null,
  cantidad: 0, costo: null, precio: null, ultima_venta: null, ultima_entrada: null,
  ...o,
})

const linea = (o: Partial<LineaVendida>): LineaVendida => ({
  producto_id: 'p', codigo: '1', descripcion: 'Producto', categoria: null, rubro_arca_id: null,
  canal: 'local', facturado: true, cantidad: 1, importe: 0, neto: 0, costo: null,
  ...o,
})

describe('el valor del stock', () => {
  const productos = [
    producto({ id: 'a', cantidad: 10, costo: 100, precio: 150 }),
    producto({ id: 'b', cantidad: 2, costo: null, precio: 1000 }),
    producto({ id: 'c', cantidad: -3, costo: 50, precio: 80 }),
    producto({ id: 'd', cantidad: 4, costo: 10, precio: null }),
  ]

  it('un producto sin costo no cuenta como costo cero, se cuenta aparte', () => {
    const v = valorDelStock(productos)
    expect(v.valor_costo).toBe(10 * 100 + 4 * 10)
    expect(v.sin_costo).toBe(1)
    expect(v.sin_precio).toBe(1)
  })

  it('la ganancia en el estante sólo mira los que tienen costo y precio', () => {
    const v = valorDelStock(productos)
    // Si restara el costo al valor de venta de todos, el producto sin
    // costo inflaría la ganancia en $2.000.
    expect(v.valor_venta).toBe(1500 + 2000)
    expect(v.ganancia).toBe(1500 - 1040)
  })

  it('el stock negativo no resta valor: se avisa', () => {
    const v = valorDelStock(productos)
    expect(v.negativos).toBe(1)
    expect(v.unidades).toBe(16)
  })

  it('agrupa por rubro con el nombre de ARCA', () => {
    const filas = valorPor(
      [producto({ cantidad: 1, precio: 10, rubro_arca_id: 750000 }), producto({ cantidad: 1, precio: 5 })],
      'rubro',
      [{ id: 750000, descripcion: 'Servicios veterinarios' }],
    )
    expect(filas.map((f) => f.nombre)).toEqual(['Servicios veterinarios', SIN_RUBRO])
  })
})

describe('la mercadería parada', () => {
  it('cuenta desde lo último que pasó: venta o entrada', () => {
    expect(diasQuieto({ ultima_venta: '2026-08-01', ultima_entrada: '2026-11-13' }, '2026-11-23', null)).toBe(10)
    expect(diasQuieto({ ultima_venta: '2026-11-20', ultima_entrada: '2026-08-01' }, '2026-11-23', null)).toBe(3)
  })

  it('sin nada registrado, cuenta desde la primera venta del sistema', () => {
    expect(diasQuieto({ ultima_venta: null, ultima_entrada: null }, '2026-11-23', '2026-08-13')).toBe(102)
    expect(diasQuieto({ ultima_venta: null, ultima_entrada: null }, '2026-11-23', null)).toBeNull()
  })

  it('no se corre un día por la zona horaria a fin de mes', () => {
    expect(diasQuieto({ ultima_venta: '2026-10-31', ultima_entrada: null }, '2026-11-01', null)).toBe(1)
  })

  it('deja afuera lo que se movió hace menos y lo que no tiene stock', () => {
    const m: Mercaderia = {
      hoy: '2026-11-23',
      primera_venta: '2026-08-13',
      depositos: [],
      productos: [
        producto({ id: 'quieto', cantidad: 5, costo: 100, ultima_venta: '2026-07-01' }),
        producto({ id: 'nuevo', cantidad: 5, costo: 100, ultima_entrada: '2026-11-01' }),
        producto({ id: 'vacio', cantidad: 0, costo: 100 }),
        producto({ id: 'caro', cantidad: 1, precio: 9000 }),
      ],
    }
    const filas = mercaderiaParada(m, 90)
    expect(filas.map((f) => f.id)).toEqual(['caro', 'quieto'])
    expect(filas[0].a_costo).toBe(false)
  })
})

describe('las ventas por rubro', () => {
  it('separa neto, IVA, con y sin factura, y deja «sin rubro» al final', () => {
    const filas = ventasPorRubro(
      [
        linea({ rubro_arca_id: null, importe: 99999, neto: 82644.63 }),
        linea({ rubro_arca_id: 477470, importe: 121, neto: 100 }),
        linea({ rubro_arca_id: 477470, importe: 110.5, neto: 100, facturado: false }),
      ],
      [{ id: 477470, descripcion: 'Venta al por menor de productos veterinarios' }],
    )
    expect(filas.map((f) => f.id)).toEqual([477470, null])
    expect(filas[0]).toMatchObject({ neto: 200, facturado: 121, sin_factura: 110.5 })
    expect(filas[0].iva).toBeCloseTo(31.5)
  })
})

describe('la veterinaria y el mayorista por separado', () => {
  const todo = {
    lineas: [linea({ producto_id: 'a', canal: 'local' }), linea({ producto_id: 'b', canal: 'online' }), linea({ producto_id: 'c', canal: 'mayorista' })],
    canales: [
      { canal: 'local' as const, ventas: 9, vendido: 900, devuelto: 0 },
      { canal: 'online' as const, ventas: 1, vendido: 100, devuelto: 0 },
      { canal: 'mayorista' as const, ventas: 1, vendido: 5000, devuelto: 500 },
    ],
    rubros: [],
  }
  it('el pedido mayorista no infla el ticket de la veterinaria', () => {
    const v = ventasDeLaParte(todo, 'veterinaria')
    expect(v.lineas.map((l) => l.producto_id)).toEqual(['a', 'b'])
    expect(totalDelPeriodo(v.canales)).toEqual({ ventas: 10, neto: 1000, ticket: 100 })
  })
  it('las dos partes suman el total', () => {
    const v = totalDelPeriodo(ventasDeLaParte(todo, 'veterinaria').canales)
    const m = totalDelPeriodo(ventasDeLaParte(todo, 'mayorista').canales)
    expect(v.neto + m.neto).toBe(totalDelPeriodo(todo.canales).neto)
    expect(v.ventas + m.ventas).toBe(11)
  })
  it('la planilla dice de qué parte es, sin perder el título', () => {
    const l = listadoDeLaParte({ antes: ['Título', 'Nota', ''], columnas: [], filas: [] }, 'mayorista')
    expect(l.antes).toEqual(['Título', 'Sólo las ventas del mayorista.', 'Nota', ''])
  })
})

describe('las ventas por canal', () => {
  it('resta lo devuelto y calcula el ticket sobre lo cobrado', () => {
    const filas = ventasPorCanal([
      { canal: 'local', ventas: 4, vendido: 1000, devuelto: 100 },
      { canal: 'online', ventas: 2, vendido: 200, devuelto: 100 },
    ])
    expect(filas.find((f) => f.canal === 'online')).toMatchObject({ neto: 100, ticket: 100 })
    // Reportes es de la veterinaria: el mayorista no tiene tarjeta.
    expect(filas.map((f) => f.canal)).toEqual(['local', 'online'])
    expect(filas.find((f) => f.canal === 'local')!.parte).toBe(90)
  })

  it('lo más vendido online no mezcla el local', () => {
    const top = masVendidos(
      [
        linea({ producto_id: 'a', canal: 'online', importe: 50 }),
        linea({ producto_id: 'b', canal: 'local', importe: 500 }),
      ],
      'online',
    )
    expect(top.map((t) => t.producto_id)).toEqual(['a'])
  })
})

describe('el margen', () => {
  it('es de cada $100 vendidos, y lo sin costo queda afuera y se informa', () => {
    const m = margen(
      [
        linea({ producto_id: 'a', cantidad: 2, importe: 300, costo: 100 }),
        linea({ producto_id: 'b', cantidad: 1, importe: 700, costo: null }),
      ],
      'producto',
    )
    expect(m.total).toMatchObject({ vendido: 300, costo: 200, margen: 100 })
    expect(m.total.porcentaje).toBeCloseTo(33.33, 1)
    expect(m.sin_costo).toBe(700)
    expect(m.cobertura).toBe(30)
  })

  it('una devolución resta cantidad y costo, no sólo el importe', () => {
    const m = margen(
      [
        linea({ producto_id: 'a', cantidad: 3, importe: 300, costo: 50 }),
        linea({ producto_id: 'a', cantidad: -1, importe: -100, costo: 50, facturado: false }),
      ],
      'producto',
    )
    expect(m.filas[0]).toMatchObject({ cantidad: 2, vendido: 200, costo: 100, margen: 100 })
  })
  it('un producto vendido con costos distintos queda en una fila, y lo vendido sin costo va aparte', () => {
    const m = margen(
      [
        linea({ producto_id: 'a', cantidad: 1, importe: 200, costo: 100 }),
        linea({ producto_id: 'a', cantidad: 2, importe: 400, costo: 120 }),
        linea({ producto_id: 'a', cantidad: 1, importe: 200, costo: null }),
      ],
      'producto',
    )
    expect(m.filas).toHaveLength(1)
    expect(m.filas[0]).toMatchObject({ cantidad: 3, vendido: 600, costo: 340, margen: 260 })
    expect(m.sin_costo).toBe(200)
  })
})

describe('el período', () => {
  it('el mes pasado termina su último día, también en enero', () => {
    expect(rangoDe('mes_pasado', '2026-01-15')).toEqual({ desde: '2025-12-01', hasta: '2025-12-31' })
    expect(rangoDe('tres_meses', '2026-11-23')).toEqual({ desde: '2026-09-01', hasta: '2026-11-23' })
    // Treinta días contra los treinta de antes.
    expect(periodoAnterior('2026-11-22', '2026-12-21')).toEqual({ desde: '2026-10-23', hasta: '2026-11-21' })
  })
})

describe('el período anterior', () => {
  it('un período que empieza el 1 se corre de a meses', () => {
    expect(periodoAnterior('2026-12-01', '2026-12-21')).toEqual({ desde: '2026-11-01', hasta: '2026-11-21' })
    expect(periodoAnterior('2026-11-01', '2026-11-30')).toEqual({ desde: '2026-10-01', hasta: '2026-10-31' })
    expect(periodoAnterior('2026-10-01', '2026-12-21')).toEqual({ desde: '2026-07-01', hasta: '2026-09-21' })
    expect(periodoAnterior('2026-01-01', '2026-12-21')).toEqual({ desde: '2025-01-01', hasta: '2025-12-21' })
  })
  it('el mes pasado en enero es diciembre del año anterior, y marzo contra febrero termina el 28', () => {
    expect(periodoAnterior('2025-12-01', '2025-12-31')).toEqual({ desde: '2025-11-01', hasta: '2025-11-30' })
    expect(periodoAnterior('2026-03-01', '2026-03-31')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
    expect(periodoAnterior('2026-03-01', '2026-03-30')).toEqual({ desde: '2026-02-01', hasta: '2026-02-28' })
  })
  it('cualquier otro rango, los mismos días justo antes', () => {
    expect(periodoAnterior('2026-12-15', '2026-12-21')).toEqual({ desde: '2026-12-08', hasta: '2026-12-14' })
    expect(periodoAnterior('2026-12-21', '2026-12-21')).toEqual({ desde: '2026-12-20', hasta: '2026-12-20' })
  })
  it('no compara contra días de antes del sistema', () => {
    expect(anteriorCompleto({ desde: '2026-11-01' }, '2026-11-25T10:00:00Z')).toBe(false)
    expect(anteriorCompleto({ desde: '2026-11-25' }, '2026-11-25T10:00:00Z')).toBe(true)
    expect(anteriorCompleto({ desde: '2026-12-01' }, null)).toBe(false)
  })
  it('suma los canales y resta lo devuelto', () => {
    expect(
      totalDelPeriodo([
        { canal: 'local', ventas: 3, vendido: 300, devuelto: 50 },
        { canal: 'online', ventas: 1, vendido: 100, devuelto: 0 },
      ]),
    ).toEqual({ ventas: 4, neto: 350, ticket: 100 })
    expect(totalDelPeriodo([]).ticket).toBeNull()
  })
})

describe('cuánto dura el stock', () => {
  const mercaderia = (productos: ProductoEnStock[], primera: string | null = '2026-11-25'): Mercaderia => ({
    hoy: '2026-12-21', primera_venta: primera, productos, depositos: [],
  })

  it('divide por los días que hay ventas cargadas, no por 60', () => {
    // Del 25/11 al 21/12 son 27 días.
    const r = duracionDelStock(mercaderia([producto({ id: 'a', cantidad: 10 })]), [linea({ producto_id: 'a', cantidad: 27 })])
    expect(r.dias).toBe(27)
    expect(r.filas[0].por_dia).toBe(1)
    expect(r.filas[0].alcanza).toBe(10)
  })

  it('con historia larga, mide 60 días', () => {
    const r = duracionDelStock(mercaderia([producto({ id: 'a', cantidad: 6 })], '2026-01-01'), [linea({ producto_id: 'a', cantidad: 120 })])
    expect(r.dias).toBe(60)
    expect(r.filas[0].alcanza).toBe(3)
  })

  it('suma los canales, deja afuera lo que no se vendió y pone primero lo agotado', () => {
    const r = duracionDelStock(
      mercaderia([
        producto({ id: 'a', cantidad: 100 }),
        producto({ id: 'b', cantidad: 0 }),
        producto({ id: 'c', cantidad: 50 }),
        producto({ id: 'd', cantidad: 5 }),
      ]),
      [
        linea({ producto_id: 'a', cantidad: 10, canal: 'local' }),
        linea({ producto_id: 'a', cantidad: 17, canal: 'online' }),
        linea({ producto_id: 'b', cantidad: 3 }),
        linea({ producto_id: 'd', cantidad: 2 }),
        linea({ producto_id: 'd', cantidad: -2 }),
        linea({ producto_id: null, cantidad: 9 }),
      ],
    )
    expect(r.filas.map((f) => f.id)).toEqual(['b', 'a'])
    expect(r.filas[0].alcanza).toBe(0)
    expect(r.filas[1].vendido).toBe(27)
  })

  it('suma el que se vendió y quedó en cero, aunque la mercadería no lo traiga', () => {
    const r = duracionDelStock(
      mercaderia([producto({ id: 'a', cantidad: 10 })]),
      [
        linea({ producto_id: 'a', cantidad: 5 }),
        linea({ producto_id: 'z', codigo: '77', descripcion: 'Vacuna agotada', cantidad: 4 }),
      ],
    )
    expect(r.filas[0]).toMatchObject({ id: 'z', codigo: '77', nombre: 'Vacuna agotada', cantidad: 0, alcanza: 0, vendido: 4 })
    expect(r.filas).toHaveLength(2)
  })
})

describe('las ventas día por día', () => {
  const dia = (d: string, neto = 10) => ({ dia: d, ventas: 1, neto })
  const corridos = (n: number) => Array.from({ length: n }, (_, i) => dia(new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)))
  it('hasta 31 días, una barra por día', () => {
    expect(barrasDeVentas(corridos(31))).toHaveLength(31)
  })
  it('más de 31 días se juntan de a 7 desde el primero', () => {
    const b = barrasDeVentas(corridos(74))
    expect(b).toHaveLength(11)
    expect(b[0]).toMatchObject({ desde: '2026-01-01', hasta: '2026-01-07', neto: 70, ventas: 7 })
    expect(b[1]).toMatchObject({ desde: '2026-01-08', hasta: '2026-01-14' })
    expect(b.at(-1)).toMatchObject({ desde: '2026-03-12', hasta: '2026-03-15', neto: 40 })
    expect(b.reduce((s, x) => s + x.neto, 0)).toBe(740)
  })
  it('el período anterior se agrupa como el elegido, aunque sea más largo', () => {
    expect(barrasDeVentas(corridos(34), false)).toHaveLength(34)
    expect(barrasDeVentas(corridos(20), true)).toHaveLength(3)
  })
})

describe('los clientes que dejaron de venir', () => {
  const cliente = (o: Partial<FrecuenciaDeCliente>): FrecuenciaDeCliente => ({
    cliente_id: 'c', nombre: 'Cliente', telefono: null, mayorista: false,
    visitas: 3, primera: '2026-10-01', ultima: '2026-10-21', total: 100, ...o,
  })
  const datos = (clientes: FrecuenciaDeCliente[]) => ({ hoy: '2026-12-21', primera_venta: '2026-09-01', clientes })

  it('venía cada 10 días: aparece a los 30 sin venir, no antes', () => {
    // 3 visitas del 1 al 21/10: cada 10 días.
    expect(clientesQueNoVuelven(datos([cliente({ ultima: '2026-11-21', primera: '2026-11-01' })]))).toHaveLength(1)
    expect(clientesQueNoVuelven(datos([cliente({ ultima: '2026-11-22', primera: '2026-11-02' })]))).toHaveLength(0)
  })
  it('venía cada 25 días: tiene que pasar el doble, más de 50', () => {
    // 3 visitas en 50 días: cada 25.
    expect(clientesQueNoVuelven(datos([cliente({ primera: '2026-09-11', ultima: '2026-10-31' })]))).toHaveLength(1) // 51 sin venir
    expect(clientesQueNoVuelven(datos([cliente({ primera: '2026-09-12', ultima: '2026-11-01' })]))).toHaveLength(0) // 50
  })
  it('con menos de 3 visitas no se juzga, y el que más compró va primero', () => {
    const r = clientesQueNoVuelven(
      datos([
        cliente({ cliente_id: 'a', visitas: 2, ultima: '2026-09-10' }),
        cliente({ cliente_id: 'b', total: 50 }),
        cliente({ cliente_id: 'c', total: 900 }),
      ]),
    )
    expect(r.map((c) => c.cliente_id)).toEqual(['c', 'b'])
    expect(r[0]).toMatchObject({ cada: 10, sin_venir: 61 })
  })
  it('con menos de 60 días de historia, la lista vacía no dice nada', () => {
    expect(hayHistoriaSuficiente({ hoy: '2026-12-21', primera_venta: '2026-11-25' })).toBe(false)
    expect(hayHistoriaSuficiente({ hoy: '2027-01-24', primera_venta: '2026-11-25' })).toBe(true)
  })
})

describe('los vendidos sin costo', () => {
  it('junta por producto, deja afuera lo que tiene costo y va del que más vendió', () => {
    const f = vendidosSinCosto([
      linea({ producto_id: 'a', codigo: '10', importe: 100, cantidad: 1 }),
      linea({ producto_id: 'b', codigo: '20', importe: 500, cantidad: 2 }),
      linea({ producto_id: 'a', codigo: '10', importe: 300, cantidad: 3, canal: 'online' }),
      linea({ producto_id: 'c', codigo: '30', importe: 900, costo: 50 }),
      linea({ producto_id: null, codigo: null, importe: 999 }),
      linea({ producto_id: 'd', codigo: '40', importe: 200, cantidad: 1 }),
      linea({ producto_id: 'd', codigo: '40', importe: -200, cantidad: -1 }),
    ])
    expect(f.map((x) => x.codigo)).toEqual(['20', '10'])
    expect(f[1]).toMatchObject({ cantidad: 4, vendido: 400 })
  })

  it('quedan sólo los activos sin costo hoy, con su código y nombre de hoy', () => {
    const vendidos = [
      { producto_id: 'a', codigo: '10', nombre: 'Viejo', cantidad: 1, vendido: 300 },
      { producto_id: 'b', codigo: '20', nombre: 'Dado de baja o con costo', cantidad: 1, vendido: 200 },
    ]
    expect(quedanSinCosto(vendidos, [{ id: 'a', codigo: '010', nombre_interno: 'Nuevo' }])).toEqual([
      { producto_id: 'a', codigo: '010', nombre: 'Nuevo', cantidad: 1, vendido: 300 },
    ])
  })

  it('la planilla se vuelve a importar sola: Código, Nombre y Costo, y nada más', () => {
    const l = sinCostoAListado([{ producto_id: 'a', codigo: '10', nombre: 'Uno', cantidad: 1, vendido: 100 }], '2026-12-01', '2026-12-21')
    const titulos = l.columnas.map((c) => c.titulo)
    const hoja = [...(l.antes ?? []).map((t) => [t]), titulos, ...l.filas]
    expect(detectarEncabezado(hoja)).toBe((l.antes ?? []).length)
    expect(Object.values(proponerMapeo(titulos))).toEqual(['codigo', 'nombre_interno', 'costo', null, null])
  })
})

describe('lo que más pesa (80/20)', () => {
  const v = (producto_id: string, importe: number) => linea({ producto_id, codigo: producto_id, descripcion: producto_id, importe })

  it('corta en los que llegan al 80 %, al 95 % y el resto; el que cruza el corte queda arriba', () => {
    const f = loQueMasPesa([v('a', 500), v('b', 250), v('c', 100), v('d', 100), v('e', 50)])
    expect(f.map((x) => [x.producto_id, x.grupo])).toEqual([
      // c empieza en 75 %: todavía es de los que mandan, aunque termine en 85 %.
      ['a', 'mandan'], ['b', 'mandan'], ['c', 'mandan'], ['d', 'medio'], ['e', 'poco'],
    ])
    expect(f[2].acumulado).toBe(85)
    expect(f.at(-1)!.acumulado).toBe(100)
    expect(resumenDePeso(f).map((r) => [r.grupo, r.productos, r.parte])).toEqual([
      ['mandan', 3, 85], ['medio', 1, 10], ['poco', 1, 5],
    ])
  })

  it('resta devoluciones, junta canales y deja afuera lo sin producto y lo que no suma', () => {
    const f = loQueMasPesa([
      v('a', 300), { ...v('a', 100), canal: 'online' }, v('a', -100),
      v('b', 100), v('b', -100),
      linea({ producto_id: null, codigo: null, descripcion: 'Flete', importe: 9000 }),
    ])
    expect(f).toHaveLength(1)
    expect(f[0]).toMatchObject({ producto_id: 'a', vendido: 300, parte: 100, grupo: 'mandan' })
  })

  it('sin ventas, nada', () => {
    expect(loQueMasPesa([])).toEqual([])
  })
})

describe('el stock para reponer', () => {
  it('el suelto cuenta los envases cerrados, y el dado de baja no es faltante', () => {
    const stock = new Map([['bolsa', 3], ['kilo', 0], ['viejo', 0], ['otro', 0]])
    const r = stockParaReponer(stock, [
      { id: 'kilo', envase_id: 'bolsa', cantidad_por_envase: 15, eliminado_en: null },
      { id: 'viejo', envase_id: null, cantidad_por_envase: null, eliminado_en: '2026-12-10T00:00:00Z' },
      { id: 'otro', envase_id: null, cantidad_por_envase: null, eliminado_en: null },
    ])
    expect(r.get('kilo')).toBe(45)
    expect(r.get('viejo')).toBe('baja')
    expect(r.get('otro')).toBe(0)
  })
})

describe('cómo pagan', () => {
  const medio = (o: Partial<import('@/lib/api/reportes').MedioDelPeriodo>) => ({
    id: 'x', nombre: 'X', tipo: 'efectivo', ventas: 1, importe: 0, en_cuotas: 0, importe_en_cuotas: 0, recibos: 0, cobrado: 0, ...o,
  })
  const datos = {
    devuelto: 500,
    medios: [
      medio({ id: 'e', nombre: 'Efectivo', importe: 600, cobrado: 100 }),
      medio({ id: 'c', nombre: 'Cuenta corriente', tipo: 'cuenta_corriente', importe: 300 }),
      medio({ id: 'f', nombre: 'Fiado', tipo: 'fiado', importe: 50 }),
      medio({ id: 't', nombre: 'Tarjeta de crédito', tipo: 'tarjeta_credito', importe: 50, en_cuotas: 1, importe_en_cuotas: 40 }),
      medio({ id: 'r', nombre: 'Transferencia', tipo: 'transferencia', ventas: 0, importe: 0, cobrado: 200 }),
    ],
  }

  it('separa lo que entró en el momento de lo que quedó a cuenta, y suma lo cobrado con recibo', () => {
    expect(resumenDeMedios(datos)).toEqual({
      vendido: 1000, entro: 650, a_cuenta: 350, cobrado: 300, en_cuotas: 1, importe_en_cuotas: 40,
    })
  })

  it('cada medio con su parte de lo vendido, del que más al que menos', () => {
    const f = filasDeMedios(datos)
    expect(f.map((x) => x.id)).toEqual(['e', 'c', 'f', 't', 'r'])
    expect(f[0].parte).toBe(60)
    expect(f[1].a_cuenta).toBe(true)
    expect(f.at(-1)!.parte).toBe(0)
  })

  it('sin ventas no divide por cero', () => {
    expect(filasDeMedios({ devuelto: 0, medios: [medio({ importe: 0, cobrado: 10 })] })[0].parte).toBe(0)
  })

  it('el Excel avisa lo devuelto sin medio', () => {
    const l = mediosAListado(filasDeMedios(datos), 500, '2026-12-01', '2026-12-21')
    expect(l.antes?.[1]).toContain('Devuelto en el período')
    expect(l.filas).toHaveLength(5)
  })
})

describe('cuándo hay movimiento', () => {
  it('cuenta los días de la semana del período', () => {
    // Lunes 14/12 al miércoles 23/12: diez días, dos lunes, martes y miércoles.
    expect(diasDelPeriodo('2026-12-14', '2026-12-23')).toEqual([2, 2, 2, 1, 1, 1, 1])
    expect(diasDelPeriodo('2026-12-21', '2026-12-21')).toEqual([1, 0, 0, 0, 0, 0, 0])
    expect(diasDelPeriodo('2026-12-22', '2026-12-21')).toEqual([0, 0, 0, 0, 0, 0, 0])
    // Un año entero: el 01/01/2026 es jueves, el jueves aparece 53 veces.
    expect(diasDelPeriodo('2026-01-01', '2026-12-31')).toEqual([52, 52, 52, 53, 52, 52, 52])
  })

  it('promedia por día, separa canales y encuentra la franja más fuerte y la más floja', () => {
    const filas = [
      { canal: 'local' as const, dia: 1, hora: 9, ventas: 10, vendido: 1000 },
      { canal: 'local' as const, dia: 1, hora: 11, ventas: 2, vendido: 400 },
      { canal: 'local' as const, dia: 4, hora: 10, ventas: 6, vendido: 600 },
      { canal: 'online' as const, dia: 7, hora: 20, ventas: 50, vendido: 9000 },
    ]
    const m = mapaDelLocal(filas, ['local'], 'ventas', '2026-12-14', '2026-12-23')
    expect(m.dias).toEqual([1, 4])
    expect(m.horas).toEqual([9, 10, 11])
    expect(m.valores[0]).toEqual([5, 0, 1]) // dos lunes
    expect(m.valores[3]).toEqual([0, 6, 0]) // un jueves
    expect(m.mejor).toEqual({ dia: 4, hora: 10, valor: 6 })
    // Cada hora tiene ventas en uno de los dos días: la mitad, cuenta. La 11 es la más floja.
    expect(m.tranquila).toEqual({ hora: 11, valor: 0.5 })
    expect(m.porDia[0]).toEqual({ dia: 1, ventas: 6, vendido: 700, ticket: 1400 / 12 })

    const plata = mapaDelLocal(filas, ['local', 'online'], 'vendido', '2026-12-14', '2026-12-23')
    expect(plata.horas).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20])
    expect(plata.maximo).toBe(9000)
  })

  it('sin ventas del canal, queda vacío', () => {
    expect(mapaDelLocal([], ['local'], 'ventas', '2026-12-01', '2026-12-21').mejor).toBeNull()
  })

  it('la hora tranquila no es una franja suelta con una sola venta', () => {
    const local = (dia: number, hora: number, ventas: number) => ({ canal: 'local' as const, dia, hora, ventas, vendido: ventas })
    const filas = [1, 2, 3, 4].flatMap((d) => [local(d, 9, 8), local(d, 13, 2), local(d, 17, 6)]).concat(local(1, 7, 1))
    const m = mapaDelLocal(filas, ['local'], 'ventas', '2026-12-14', '2026-12-17')
    expect(m.tranquila?.hora).toBe(13)
  })
})

describe('productos que se compran juntos', () => {
  const par = (a: string, ventas_a: number, b: string, ventas_b: number, juntos: number) => ({
    a_id: a, a_codigo: null, a_nombre: a, ventas_a, b_id: b, b_codigo: null, b_nombre: b, ventas_b, juntos,
  })

  it('pone primero al que se vende menos y saca los que van juntos por casualidad', () => {
    const r = paresQueVanJuntos({
      ventas: 1000,
      pares: [
        // Vacuna con antirrábica: 26 de 40, mucho más que el azar.
        par('Quíntuple', 100, 'Antirrábica', 40, 26),
        // Un genérico que sale con todo: 19 juntos, pero el azar daría 86.
        par('Atención', 290, 'Accesorios', 300, 19),
        par('Aguja', 30, 'Jeringa', 25, 13),
      ],
    })
    expect(r.map((p) => p.cuando.nombre)).toEqual(['Antirrábica', 'Jeringa'])
    expect(r[0].tambien.nombre).toBe('Quíntuple')
    expect(r[0].parte).toBe(65)
    expect(r[0].veces).toBeCloseTo(6.5)
  })

  it('sin ventas queda vacío, y el Excel lleva todos', () => {
    expect(paresQueVanJuntos({ ventas: 0, pares: [par('a', 1, 'b', 1, 3)] })).toEqual([])
    const r = paresQueVanJuntos({ ventas: 100, pares: [par('a', 5, 'b', 6, 3), par('c', 4, 'd', 4, 3)] })
    expect(juntosAListado(r, '2026-12-01', '2026-12-21').filas).toHaveLength(2)
  })
})
