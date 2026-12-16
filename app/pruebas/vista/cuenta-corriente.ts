/*
  Base y sesión de mentira para mirar los colores de la cuenta corriente
  (ver cuenta-corriente.html): la ficha del cliente, pestaña Cuenta
  corriente, y el resumen en PDF. Todo con datos inventados; nada sale de
  la computadora. ?resumen para abrir directo el resumen.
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

const CLIENTE = '00000000-0000-4000-8000-0000000000c1'
const cliente = {
  id: CLIENTE, codigo: '1042', tipo_persona: 'fisica', nombre: 'PÉREZ, JUAN (inventado)', nombre_fantasia: null,
  condicion_iva_id: 5, tipo_documento_id: 96, numero_documento: '20111222', calle: 'San Martín', numero: '123',
  piso_depto: null, localidad: 'Oberá', provincia: 'Misiones', codigo_postal: '3360', telefono: null, email: null,
  descuento_porcentaje: 0, lista_precio_id: null, cuenta_corriente: true, precio_a_convenir: false,
  limite_credito: 500000, dias_vencimiento: 30, iibb_percepcion_excluido: false, iibb_certificado_numero: null,
  iibb_certificado_vigencia_hasta: null, observaciones: null, activo: true, mayorista: false, zona: null,
}

// Del más viejo al más nuevo; importe positivo sube la deuda.
const base: [string, string, number, string | null][] = [
  ['2026-11-03', 'venta', 140000, 'Factura B 0004-00033269'],
  ['2026-11-10', 'cobranza', -160000, 'Recibo 0004-00106627'],
  ['2026-11-12', 'venta', 151002.86, 'Factura B 0004-00033270'],
  ['2026-11-20', 'nota_credito', -12000, 'Nota de crédito B 0004-00000311'],
  ['2026-12-02', 'cobranza', -200000, 'Recibo 0004-00107882'],
  ['2026-12-05', 'ajuste', 3500, 'Ajuste por diferencia de precio'],
  ['2026-12-10', 'venta', 63227.46, 'Factura B 0004-00035366'],
  ['2026-12-16', 'venta', 90281.56, 'Factura B 0004-00036832'],
]
const movimientos = base.map(([f, tipo, importe, concepto], i) => ({
  id: `m${i}`, tipo, importe, concepto, vencimiento: tipo === 'venta' ? new Date(new Date(`${f}T12:00:00`).getTime() + 30 * 864e5).toISOString().slice(0, 10) : null,
  ocurrido_en: `${f}T12:00:00-03:00`, referencia_tipo: null, referencia_id: null, usuario: { nombre: 'Lucas' },
}))
const saldo = movimientos.reduce((s, m) => s + m.importe, 0)

function resumen() {
  let corrido = 0
  const filas = movimientos.map((m, i) => {
    corrido += m.importe
    return { orden: i, fecha: m.ocurrido_en.slice(0, 10), tipo: m.tipo, concepto: m.concepto, vencimiento: m.vencimiento, debe: Math.max(m.importe, 0), haber: Math.max(-m.importe, 0), saldo: Math.round(corrido * 100) / 100 }
  })
  return {
    cliente: { id: CLIENTE, codigo: '1042', nombre: cliente.nombre, documento_sigla: 'DNI', documento: '20111222', condicion_iva: 'Consumidor final', domicilio: 'San Martín 123', localidad: 'Oberá', telefono: null, email: null, limite_credito: 500000 },
    desde: '2026-11-01', hasta: '2026-12-16', hoy: '2026-12-16', saldo_anterior: 0, movimientos: filas,
    total_debe: filas.reduce((s, f) => s + f.debe, 0), total_haber: filas.reduce((s, f) => s + f.haber, 0),
    saldo_final: Math.round(saldo * 100) / 100, vencido_hoy: 0, vencimiento_mas_antiguo: null,
  }
}

function json(cuerpo: unknown, estado = 200, total?: number) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Content-Range': `0-0/${total ?? '*'}` } })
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
      id: USUARIO, nombre: 'Vista de prueba', email: 'vista@ejemplo.com', activo: true,
      rol: { nombre: 'Administrador', rol_permiso: ['clientes.ver', 'clientes.editar', 'cuenta_corriente.cobrar'].map((permiso_clave) => ({ permiso_clave })) },
    }
    return json(unaSola ? perfil : [perfil])
  }
  if (pathname === '/rest/v1/cliente') {
    const fila = { ...cliente, cuenta_corriente_saldo: { saldo } }
    return json(unaSola ? fila : [fila], 200, 1)
  }
  if (pathname === '/rest/v1/cuenta_corriente_saldo') return json(unaSola ? { saldo } : [{ saldo }])
  if (pathname === '/rest/v1/movimiento_cuenta_corriente') return json([...movimientos].reverse(), 200, movimientos.length)
  if (pathname === '/rest/v1/configuracion') return json([{ clave: 'comercio.razon_social', valor: 'Comercio de prueba' }])
  if (pathname === '/rest/v1/rpc/resumen_cuenta_corriente') return json(resumen())
  return json(unaSola ? null : [])
}
window.history.replaceState(null, '', new URLSearchParams(location.search).has('resumen') ? `/cuenta-corriente/${CLIENTE}?desde=2026-11-01&hasta=2026-12-16` : '/clientes')
await import('/src/main.tsx')
