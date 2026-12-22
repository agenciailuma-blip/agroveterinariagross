/*
  Base y sesión de mentira para mirar quién ve los costos (ver costos.html).

  `?ver=stock`, `inventario` o `productos`; `&rol=vendedor`, `encargado` o
  `administrador`. Como la base real, `vista_stock` y las vistas de inventario
  entregan el costo vacío al vendedor. Nada sale de la computadora; lo que se
  guarda queda en `window.guardado`, para revisar qué manda la ficha.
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

const pedido = new URLSearchParams(location.search)
const rol = pedido.get('rol') ?? 'administrador'
const veCostos = rol !== 'vendedor'
const PERMISOS = ['productos.ver', 'productos.crear', 'productos.editar', 'stock.ver', 'stock.inventariar', 'ventas.crear']
if (rol === 'encargado') PERMISOS.push('compras.ver')
if (rol === 'administrador') PERMISOS.push('compras.ver', 'reportes.ver')

const NOMBRES = ['Ivermectina 1% x 500 ml', 'Alimento perro adulto raza grande 21 kg con un nombre largo', 'Vacuna aftosa x 50 dosis', 'Pipeta antipulgas gato 4 kg']
const costo = (i: number) => (veCostos && i % 3 !== 2 ? 1000 + i * 370 : null)
const stock = Array.from({ length: 60 }, (_, i) => ({
  producto_id: `p${i}`, id: `p${i}`, codigo: String(1000 + i), nombre_interno: NOMBRES[i] ?? `Producto de prueba ${i}`, nombre_publico: null,
  unidad_medida: 'unidad', cantidad: i % 5, disponible: i % 5, umbral_bajo: 8, umbral_critico: 3, estado: i % 5 === 0 ? 'critico' : 'bajo',
  precio_venta: 1500 + i * 550, costo: costo(i), margen_sobre_costo: costo(i) && 45, envase_id: null, activo: true, publicado: false,
  descripcion: null, categoria_id: null, marca_id: null, presentacion_id: null, rubro_arca_id: null, proveedor_id: null, alicuota_iva_id: 5,
  condicion_iva: 'gravado', permite_fraccionamiento: false, precio_en_cada_venta: false, es_producto_veterinario: false, requiere_receta: false,
  es_fitosanitario: false, controla_lote: false, controla_vencimiento: false, principio_activo: null, revisado_en: null, cantidad_por_envase: null,
  peso_kg: null, unidades_por_bulto: null, dias_reposicion: null,
}))
const SIN_COSTO = stock.map(({ costo: _c, margen_sobre_costo: _m, ...p }) => p)
const tomas = [
  { id: 't1', nombre: 'Conteo de diciembre', sector: 'Góndola 3 — Alimentos', estado: 'abierto', deposito_id: 'd1', deposito: 'Local', abierto_en: '2026-12-20T12:00:00Z', abierto_por_nombre: 'Lucas', contados: 20, con_diferencia: 9, diferencia_valorizada: veCostos ? -48500 : 0 },
  { id: 't2', nombre: 'Farmacia', sector: null, estado: 'cerrado', deposito_id: 'd1', deposito: 'Local', abierto_en: '2026-12-01T12:00:00Z', abierto_por_nombre: 'Lucas', contados: 90, con_diferencia: 4, diferencia_valorizada: veCostos ? 12300 : 0 },
]
const conteos = stock.slice(0, 20).map((p, i) => {
  const diferencia = i % 3 === 0 ? 0 : i % 2 ? -2 : 1
  return { id: `l${i}`, inventario_id: 't1', producto_id: p.id, codigo: p.codigo, nombre_interno: p.nombre_interno, unidad_medida: 'unidad', cantidad_sistema: 5, cantidad_contada: 5 + diferencia, diferencia, costo: p.costo, diferencia_valorizada: diferencia * (p.costo ?? 0), aplicado: false, contado_por_nombre: 'Lucas', contado_en: '2026-12-20T12:00:00Z' }
})

const TABLAS: Record<string, unknown[]> = {
  usuario: [{ id: USUARIO, nombre: 'Vista de prueba', email: 'vista@ejemplo.com', activo: true, rol: { nombre: rol, rol_permiso: PERMISOS.map((p) => ({ permiso_clave: p })) } }],
  vista_stock: stock, vista_stock_por_deposito: stock, producto: SIN_COSTO, vista_inventario: tomas, vista_inventario_linea: conteos,
  deposito: [{ id: 'd1', nombre: 'Local', activo: true, es_principal: true }],
  alicuota_iva: [{ id: 5, descripcion: '21%' }],
}

function json(cuerpo: unknown, total = 0) {
  return new Response(JSON.stringify(cuerpo), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-49/${total}` } })
}

const guardado: { tabla: string; metodo: string; cuerpo: unknown }[] = []
Object.assign(window, { guardado })

const original = window.fetch.bind(window)
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
  if (!url.includes(`${REF}.supabase.co`)) return original(entrada, init)
  const { pathname, searchParams } = new URL(url)
  const tabla = pathname.replace('/rest/v1/', '')
  const unaSola = new Headers(init?.headers).get('Accept')?.includes('vnd.pgrst.object')
  if (pathname.startsWith('/auth/')) return json({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (init?.method && !['GET', 'HEAD'].includes(init.method)) {
    if (!tabla.startsWith('rpc/')) guardado.push({ tabla, metodo: init.method, cuerpo: init.body ? JSON.parse(String(init.body)) : null })
    return json(unaSola ? { id: 'p0' } : [])
  }
  const id = (searchParams.get('id') ?? searchParams.get('producto_id'))?.replace('eq.', '')
  let filas = TABLAS[tabla] ?? []
  if (id && !id.includes('.')) filas = filas.filter((f) => (f as { id?: string }).id === id)
  const desde = Number(searchParams.get('offset') ?? 0)
  return json(unaSola ? (filas[0] ?? null) : filas.slice(desde, desde + Number(searchParams.get('limit') ?? 1000)), filas.length)
}

window.history.replaceState(null, '', `/${pedido.get('ver') ?? 'stock'}`)
await import('/src/main.tsx')
