/*
  Base y sesión de mentira para mirar Reportes (ver reportes.html).

  Antes de cargar el sistema se reemplaza `fetch`: todo pedido a la base
  contesta con datos inventados y nada sale de la computadora. Las ventas
  cambian según el período pedido, para ver la comparación contra el
  anterior. `?ver=mercaderia` o `?ver=ventas` abre esa pestaña. Con
  `?mayorista` abre Mayorista → Estadísticas (y `&ver=ventas` o `&ver=vendedores`).
*/

const REF = new URL(import.meta.env.VITE_SUPABASE_URL as string).hostname.split('.')[0]
const USUARIO = '00000000-0000-4000-8000-000000000001'

function b64(o: unknown) {
  return btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}
const exp = Math.floor(Date.now() / 1000) + 86400
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USUARIO, role: 'authenticated', exp, aud: 'authenticated' })}.firma`
localStorage.setItem(
  `sb-${REF}-auth-token`,
  JSON.stringify({
    access_token: token,
    refresh_token: 'falso',
    token_type: 'bearer',
    expires_in: 86400,
    expires_at: exp,
    user: { id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }),
)

const HOY = new Date(Date.now() - 3 * 3600_000).toISOString().slice(0, 10)
const PRIMERA_VENTA = '2026-10-01'

const NOMBRES = [
  'Ivermectina 1% x 500 ml', 'Alimento perro adulto raza grande 21 kg', 'Vacuna aftosa x 50 dosis', 'Pipeta antipulgas gato 4 kg',
  'Jeringa descartable 10 ml', 'Collar antiparasitario perro', 'Semilla de maíz híbrido bolsa 20 kg', 'Sales minerales bovinos 25 kg',
  'Shampoo medicado 250 ml', 'Alimento gato castrado 7,5 kg', 'Glifosato 20 litros', 'Comedero acero inoxidable mediano',
]
const productos = Array.from({ length: 140 }, (_, i) => ({
  id: `p${i}`,
  codigo: String(1000 + i),
  nombre: i < NOMBRES.length ? NOMBRES[i] : `Producto de prueba número ${i} con un nombre bastante largo`,
  categoria: ['Farmacia', 'Alimentos', 'Agro'][i % 3],
  rubro_arca_id: null,
  proveedor: ['Distribuidora Norte', 'Agro Sur'][i % 2],
  cantidad: i % 9 === 0 ? 0 : (i * 7) % 40,
  costo: 1000 + i * 37,
  precio: 1500 + i * 55,
  ultima_venta: '2026-12-10',
  ultima_entrada: '2026-11-01',
}))

const dias = (d: string, h: string) => Math.round((Date.parse(h) - Date.parse(d)) / 86_400_000) + 1

function ventas(desde: string, hasta: string) {
  const inicio = desde < PRIMERA_VENTA ? PRIMERA_VENTA : desde
  const n = Math.max(0, dias(inicio, hasta))
  // El período más reciente vende un poco más que el anterior.
  const factor = hasta >= HOY ? 1.15 : 1
  const lineas = productos.slice(0, 90).map((p, i) => ({
    producto_id: p.id, codigo: p.codigo, descripcion: p.nombre, categoria: p.categoria, rubro_arca_id: null,
    canal: i % 10 === 0 ? 'online' : i % 7 === 0 ? 'mayorista' : 'local', facturado: true,
    cantidad: Math.round(n * factor * ((i % 5) + 1) / 6),
    importe: Math.round(n * factor * ((i % 5) + 1) / 6) * p.precio, neto: 0, costo: i % 3 === 0 ? null : p.costo,
  })).filter((l) => l.cantidad > 0)
  const suma = (c: string) => lineas.filter((l) => l.canal === c).reduce((s, l) => s + l.importe, 0)
  return {
    lineas,
    canales: n === 0 ? [] : [
      { canal: 'local', ventas: Math.round(n * 110 * factor), vendido: suma('local'), devuelto: 0 },
      { canal: 'online', ventas: Math.round(n * 4), vendido: suma('online'), devuelto: 1200 },
      { canal: 'mayorista', ventas: Math.round(n * 2 * factor), vendido: suma('mayorista'), devuelto: 0 },
    ],
    rubros: [],
  }
}

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
}

function rpc(nombre: string, p: Record<string, unknown>): Response {
  const may = p.p_parte === 'mayorista'
  if (nombre === 'metricas_de_venta') {
    const x = may ? 1 : 4
    const t = (ventas: number, total: number) => ({ ventas: ventas * x, total: total * x })
    return json({
      alcance: 'todo', primero_del_mes: '2026-12-01', hoy: t(30, 900000), semana: t(200, 7000000), mes: t(700, 24000000),
      hoy_anterior: t(28, 850000), semana_anterior: t(210, 7300000), mes_anterior: t(650, 21000000),
      tramo_del_mes_anterior: { desde: '2026-11-01', hasta: '2026-11-22' }, mas_vendidos: [], por_vendedor: [],
    })
  }
  if (nombre === 'mayorista_estadisticas') {
    const clientes = Array.from({ length: 64 }, (_, i) => ({
      cliente_id: `m${i}`, nombre: i === 1 ? 'ESTABLECIMIENTO GANADERO LOS LAPACHOS DE LA COSTA DEL URUGUAY S.R.L.' : `MAYORISTA DE PRUEBA ${i}`, nombre_fantasia: i === 2 ? 'El Galpón' : null,
      localidad: ['Oberá', 'Leandro N. Alem', 'Campo Viera'][i % 3], ruta: ['Ruta 14', 'Ruta 103', null][i % 3], zona: null,
      vendido: 2600000 - i * 40000, ventas: 3, unidades: 55 - (i % 50), pedidos: 1 + (i % 4), cargado: 2600000 - i * 40000, pendiente: i % 4 === 3 ? 0 : 1200000 - i * 18000,
      saldo: i % 4 === 3 ? (i === 3 ? -650 : 0) : 1200000 - i * 18000 + (i % 5 === 0 ? 700000 : 0), vencido: i % 10 === 0 ? 350000 : 0, vencido_desde: null,
      ultimo_pedido_en: '2026-12-15T12:00:00Z', ultimo_pedido_numero: i,
    }))
    return json({ clientes, productos: productos.slice(0, 20).map((q, i) => ({ cliente_id: `m${i % 5}`, producto_id: q.id, codigo: q.codigo, nombre: q.nombre, unidades: 80 - i, vendido: 1400000 - i * 50000 })) })
  }
  if (nombre === 'reporte_equipo_vendedores') {
    const g = (id: string, nombre: string, ventas: number, cobrado: number) => ({
      id, nombre, rol: 'Vendedor', compartida: false, ventas, cobrado, devuelto: 0, devoluciones: 0, renglones: ventas * 6, dias: 12, clientes: 14, ventas_con_cliente: ventas,
      a_cuenta: cobrado, anuladas: 0, anulado: 0, borradores: 0, en_borrador: 0, con_costo: cobrado * 0.6, costo: cobrado * 0.45, rebajas: 0, rebajado: 0, subas: 0,
    })
    return json({
      vendedores: may ? [g('v1', 'Lucas de prueba', 44, 19000000), g('v2', 'Facundo de prueba', 14, 5600000)] : [g('v1', 'Lucas de prueba', 900, 30000000), g('v3', 'José de prueba', 700, 21000000)],
      semanas: [], horas: [], categorias: [], productos: [], precios_cambiados: [],
    })
  }
  if (nombre === 'reporte_mercaderia') {
    return json({ hoy: HOY, primera_venta: PRIMERA_VENTA, productos, depositos: [] })
  }
  if (nombre === 'reporte_ventas') return json(ventas(String(p.p_desde), String(p.p_hasta)))
  if (nombre === 'reporte_ventas_por_hora') {
    // Lunes a sábado de 8 a 19, con picos a la mañana y el sábado.
    const filas = []
    for (let dia = 1; dia <= 6; dia++) {
      for (let hora = 8; hora <= (dia === 6 ? 13 : 19); hora++) {
        const pico = (hora >= 9 && hora <= 11 ? 3 : 1) * (dia === 6 ? 2 : 1)
        const ventas = pico * 4 + ((dia * 7 + hora * 3) % 5)
        filas.push({ canal: 'local', dia, hora, ventas, vendido: ventas * 31000 })
      }
    }
    filas.push({ canal: 'online', dia: 7, hora: 21, ventas: 3, vendido: 90000 })
    filas.push({ canal: 'mayorista', dia: 2, hora: 10, ventas: 5, vendido: 1500000 })
    return json(filas)
  }
  if (nombre === 'reporte_productos_juntos') {
    const par = (a: string, va: number, b: string, vb: number, juntos: number) => ({
      a_id: a, a_codigo: String(1000 + a.length), a_nombre: a, ventas_a: va,
      b_id: b, b_codigo: String(2000 + b.length), b_nombre: b, ventas_b: vb, juntos,
    })
    const pares = [
      par('Vacuna quíntuple', 100, 'Vacuna antirrábica', 40, 26),
      par('Aguja descartable', 30, 'Jeringa de 10 con un nombre bastante largo para ver cómo se parte', 25, 13),
      par('Champú dermatológico 500', 25, 'Prednisolona 20 mg', 60, 10),
      par('Atención', 290, 'Accesorios varios', 300, 19),
    ]
    for (let i = 0; i < 60; i++) pares.push(par(`Producto de prueba ${i}`, 12 + (i % 7), `Otro producto ${i}`, 20 + (i % 5), 3 + (i % 4)))
    return json({ ventas: 3400, pares })
  }
  if (nombre === 'reporte_medios_de_pago') {
    const m = (id: string, nombre: string, tipo: string, ventas: number, importe: number, cobrado = 0, cuotas = 0) => ({
      id, nombre, tipo, ventas, importe, en_cuotas: cuotas ? 3 : 0, importe_en_cuotas: cuotas, recibos: cobrado ? 4 : 0, cobrado,
    })
    return json({
      devuelto: 12000,
      medios: [
        m('e', 'Efectivo', 'efectivo', 900, 21500000, 1800000),
        m('d', 'Tarjeta de débito', 'tarjeta_debito', 400, 14200000, 350000),
        m('c', 'Cuenta corriente con un nombre de medio bastante largo', 'cuenta_corriente', 90, 18750000),
        m('q', 'QR', 'transferencia', 300, 8100000),
        m('t', 'Tarjeta de crédito', 'tarjeta_credito', 80, 4300000, 0, 950000),
        m('r', 'Transferencia', 'transferencia', 70, 2600000, 3100000),
        m('f', 'Fiado', 'fiado', 4, 180000),
        m('h', 'Cheque', 'cheque', 1, 250000, 1200000),
      ],
    })
  }
  if (nombre === 'reporte_ventas_por_dia') {
    const filas = []
    for (let t = Date.parse(String(p.p_desde)); t <= Date.parse(String(p.p_hasta)); t += 86_400_000) {
      const dia = new Date(t).toISOString().slice(0, 10)
      const dow = new Date(t).getUTCDay()
      const hay = dia >= PRIMERA_VENTA && dia <= HOY
      const base = dow === 0 ? 0 : dow === 6 ? 2_100_000 : 4_000_000 + ((t / 86_400_000) % 7) * 350_000
      filas.push({ dia, ventas: hay ? Math.round(base / 40_000) : 0, neto: hay ? Math.round((may ? base / 4 : base) * (dia >= '2026-12-01' ? 1.12 : 1)) : 0 })
    }
    return json(filas)
  }
  if (nombre === 'reporte_clientes_frecuencia') {
    const clientes = Array.from({ length: 64 }, (_, i) => ({
      cliente_id: `c${i}`,
      nombre: i === 0 ? 'Establecimiento ganadero Los Lapachos de la Costa del Uruguay S.R.L.' : `Cliente ${i}`,
      telefono: i % 4 === 0 ? null : `3755 41-${String(1000 + i * 37).slice(0, 4)}`,
      mayorista: i % 5 === 0,
      visitas: 3 + (i % 6),
      primera: '2026-10-01',
      ultima: `2026-${i % 3 === 0 ? '12-15' : '10-2' + (i % 9)}`,
      total: 150_000 + i * 43_000,
    }))
    return json({ hoy: HOY, primera_venta: PRIMERA_VENTA, clientes: may ? clientes.filter((c) => c.mayorista) : clientes })
  }
  return json(null)
}

const original = window.fetch.bind(window)
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
  if (!url.includes(`${REF}.supabase.co`)) return original(entrada, init)
  const { pathname } = new URL(url)
  const unaSola = new Headers(init?.headers).get('Accept')?.includes('vnd.pgrst.object')

  if (pathname.startsWith('/auth/')) return json({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (pathname === '/rest/v1/usuario') {
    const perfil = {
      id: USUARIO,
      nombre: 'Vista de prueba',
      email: 'vista@ejemplo.com',
      activo: true,
      rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'reportes.ver' }, { permiso_clave: 'clientes.ver' }, { permiso_clave: 'mayorista.atender' }, { permiso_clave: 'ventas.ver_todas' }, { permiso_clave: 'cuentacorriente.ver' }] },
    }
    return json(unaSola ? perfil : [perfil])
  }
  // Los productos que siguen sin costo hoy (botón «Bajar los que no tienen costo»).
  if (pathname === '/rest/v1/producto') {
    return json(productos.map((p) => ({ id: p.id, codigo: p.codigo, nombre_interno: p.nombre })))
  }
  if (pathname.startsWith('/rest/v1/rpc/')) {
    const cuerpo = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    return rpc(pathname.replace('/rest/v1/rpc/', ''), cuerpo)
  }
  return json(unaSola ? null : [])
}

const pedido = new URLSearchParams(location.search)
const ver = pedido.get('ver')
window.history.replaceState(null, '', `${pedido.has('mayorista') ? '/mayorista/estadisticas' : pedido.has('inicio') ? '/' : '/reportes'}${ver ? `?ver=${ver}` : ''}`)
await import('/src/main.tsx')
