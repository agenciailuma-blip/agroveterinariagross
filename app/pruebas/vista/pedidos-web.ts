/*
  Base y sesión de mentira para mirar el aviso de pedidos web (ver pedidos-web.html):
  la campanita, el cartel de pedido nuevo y la casilla en la ficha de la persona.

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

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const pedido = (id: string, numero: string, nombre: string, total: number, min: number, entrega: 'retira' | 'envio', estado = 'recibido') => ({
  id, numero, estado, pagado_en_la_web: true, medio_pago: 'mercadopago', referencia_pago: null, entrega,
  domicilio: entrega === 'envio' ? 'Mburucuyá 2241' : null, localidad: entrega === 'envio' ? 'Oberá' : null,
  contacto: '3755 123456', email: 'comprador@ejemplo.com', revisar: null, revisado_en: null,
  recibido_en: hace(min), preparado_en: null, entregado_en: null, cancelado_en: null, motivo_cancelacion: null,
  venta_id: `v-${id}`, venta_codigo: `WEB-${id}`, venta_estado: 'pendiente', total, cobrada_en: null, observaciones: null,
  cliente_nombre: nombre, cliente_documento: '30111222', comprobante_id: null, comprobante_estado: null, comprobante: null,
  lineas: [{ codigo: 'A-1', descripcion: 'Balanceado Perro Adulto 20 kg', cantidad: 1, precio: total, importe: total }],
})
const pedidos = [
  pedido('p3', 'GR-MXG7Q2K1001', 'Vanesa Baldez', 107400, 2, 'envio'),
  pedido('p2', 'GR-MXG5ZZ8A774', 'Carlos Benítez de la Fuente', 46000, 95, 'retira'),
  pedido('p1', 'GR-MXF0AB12345', 'Marta Gómez', 21200, 300, 'envio', 'preparado'),
]
// Esta PC avisa: el pedido de hace 2 minutos tiene que saltar.
localStorage.setItem('gross.avisa_pedidos_web', 'si')

const ROL = 'r-admin'
const usuarios = [
  { id: USUARIO, nombre: 'Vista de prueba', email: 'vista@ejemplo.com', telefono: null, rol_id: ROL, opera_con_pin: false, auth_user_id: 'a1', activo: true, rol: { nombre: 'Administrador' } },
  { id: 'u-jose', nombre: 'José Quipildor', email: null, telefono: null, rol_id: ROL, opera_con_pin: true, auth_user_id: null, activo: true, rol: { nombre: 'Vendedor' } },
]
let avisos: { usuario_id: string; mail: string }[] = []

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
}

const original = window.fetch.bind(window)
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
  if (!url.includes(`${REF}.supabase.co`)) return original(entrada, init)
  const { pathname, searchParams } = new URL(url)
  const metodo = (init?.method ?? 'GET').toUpperCase()
  const cuerpo = init?.body && typeof init.body === 'string' ? JSON.parse(init.body) : null
  const unaSola = new Headers(init?.headers).get('Accept')?.includes('vnd.pgrst.object')
  const desde = Number(new Headers(init?.headers).get('Range')?.split('-')[0] ?? 0)

  if (pathname.startsWith('/auth/')) return json({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (pathname === '/rest/v1/usuario' && (searchParams.get('select') ?? '').includes('rol_permiso')) {
    const perfil = {
      id: USUARIO,
      nombre: 'Vista de prueba',
      email: 'vista@ejemplo.com',
      activo: true,
      rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'tienda.pedidos' }, { permiso_clave: 'usuarios.gestionar' }] },
    }
    return json(unaSola ? perfil : [perfil])
  }
  if (pathname === '/rest/v1/usuario') return metodo === 'GET' ? json(usuarios) : new Response(null, { status: 204 })
  if (pathname === '/rest/v1/rol') return json([{ id: ROL, nombre: 'Administrador', descripcion: null, es_sistema: true }])
  if (pathname === '/rest/v1/aviso_pedido_web') {
    if (metodo === 'GET') return json(avisos)
    if (metodo === 'POST') avisos = [...avisos.filter((a) => a.usuario_id !== cuerpo.usuario_id), { usuario_id: cuerpo.usuario_id, mail: cuerpo.mail }]
    if (metodo === 'DELETE') avisos = avisos.filter((a) => `eq.${a.usuario_id}` !== searchParams.get('usuario_id'))
    return new Response(null, { status: 204 })
  }
  if (pathname === '/rest/v1/rpc/pedidos_web') return json(desde ? [] : pedidos)
  if (pathname === '/rest/v1/rpc/contadores_del_menu') return json({ pedidos: 3, mayorista: 0, cobros: 0 })
  if (pathname === '/rest/v1/rpc/pedido_web_reintegros') return json([])
  if (pathname.startsWith('/rest/v1/rpc/')) return json(null)
  return json(unaSola ? null : [])
}

// Con ?foco, un campo con el foco antes de que salte el cartel: al cerrarlo, el foco tiene que volver ahí.
if (new URLSearchParams(location.search).has('foco')) {
  const campo = Object.assign(document.createElement('input'), { id: 'foco-prueba', placeholder: 'Buscador de prueba' })
  document.body.prepend(campo)
  campo.focus()
}
window.history.replaceState(null, '', new URLSearchParams(location.search).get('ir') ?? '/pedidos')
await import('/src/main.tsx')
