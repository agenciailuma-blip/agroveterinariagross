/*
  Base y sesión de mentira para mirar Compras › Cargar una factura (ver compras.html).

  Antes de cargar el sistema se reemplaza `fetch`: todo pedido a la base
  contesta con datos inventados y nada sale de la computadora. La sesión
  es un token falso guardado donde lo busca la librería de Supabase.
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

const proveedores = [
  { id: 'p1', nombre: 'MAR MIGUEL A. RAMONDA E HIJOS S.A.', activo: true },
  { id: 'p2', nombre: 'Distribuidora del Litoral', activo: true },
]
const tipos = [
  { id: 1, descripcion: 'Factura A', clase: 'A', familia: 'factura', signo: 1 },
  { id: 6, descripcion: 'Factura B', clase: 'B', familia: 'factura', signo: 1 },
]
const alicuotas = [
  { id: 3, descripcion: '0%', porcentaje: 0 },
  { id: 4, descripcion: '10,5%', porcentaje: 10.5 },
  { id: 5, descripcion: '21%', porcentaje: 21 },
]

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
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
      rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'compras.registrar' }, { permiso_clave: 'compras.ver' }] },
    }
    return json(unaSola ? perfil : [perfil])
  }
  if (pathname === '/rest/v1/proveedor') return json(proveedores)
  if (pathname === '/rest/v1/tipo_comprobante') return json(tipos)
  if (pathname === '/rest/v1/alicuota_iva') return json(alicuotas)
  if (pathname.startsWith('/storage/')) return json({ Key: 'promos/x.jpg' })
  if (pathname.startsWith('/rest/v1/rpc/')) return json(null)
  return json(unaSola ? null : [])
}

window.history.replaceState(null, '', '/compras')
await import('/src/main.tsx')
