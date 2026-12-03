/*
  Base y sesión de mentira para mirar Promos › Trivias (ver promos.html).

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

const TRIVIA_ID = '11111111-1111-4111-8111-111111111111'
const ahora = new Date().toISOString()
let trivias: Record<string, unknown>[] = [
  {
    id: TRIVIA_ID,
    slug: 'evento-diciembre',
    nombre: 'Evento de diciembre',
    estado: 'activa',
    titulo: '¡Jugá y ganá!',
    texto: 'Respondé unas preguntas sobre tu mascota y llevate un regalo.',
    final: 'cartas',
    premio: 'Muestra gratis',
    retiro: 'Mostrá esta pantalla en el stand de Gross.',
    imagen_cara: null,
    preguntas: [
      { tipo: 'si_no', texto: '¿Los perros pueden comer chocolate?', correcta: 1, acierto: 'Les hace mal.', error: 'Les hace mal, aunque sea poquito.' },
      { tipo: 'opciones', texto: '¿Qué porcentaje de sus envases se puede reciclar?', opciones: ['50 %', '75 %', '100 %'], correcta: 2, acierto: '¡Todos!', error: 'Se pueden reciclar todos.' },
    ],
    creado_en: ahora,
    actualizado_en: ahora,
  },
]
const NOMBRES = ['Ana Pérez', 'Beto Gómez', 'Carla Fernández de los Santos Benítez', 'Dani Kowalski', 'Eli Schmidt']
const LOCALIDADES = ['Oberá', 'Posadas', 'Campo Viera', 'Leandro N. Alem', 'Aristóbulo del Valle']
const participaciones = Array.from({ length: 63 }, (_, i) => ({
  id: `22222222-2222-4222-8222-${String(i).padStart(12, '0')}`,
  trivia_id: TRIVIA_ID,
  nombre: NOMBRES[i % 5],
  localidad: LOCALIDADES[(i * 3) % 5],
  whatsapp: `3755${String(100000 + i * 7919).slice(0, 6)}`,
  mascota: ['perro', 'gato', 'otro'][i % 3],
  edad: ['cachorro', 'adulto', 'senior'][i % 3],
  alimento: ['Balanceado de cachorro razas medianas', 'Comida casera', 'Alimento para gatos castrados'][i % 3],
  consentimiento: i % 5 !== 0,
  aciertos: i % 3,
  preguntas: 2,
  codigo: `GROSS-${(1000 + i * 37).toString(36).toUpperCase().padStart(4, 'X')}`,
  premio: 'Muestra gratis',
  creado_en: new Date(Date.now() - i * 600_000).toISOString(),
  entregado_en: i % 4 === 0 ? ahora : null,
}))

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

  if (pathname.startsWith('/auth/')) return json({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (pathname === '/rest/v1/usuario') {
    const perfil = {
      id: USUARIO,
      nombre: 'Vista de prueba',
      email: 'vista@ejemplo.com',
      activo: true,
      rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'promos.administrar' }, { permiso_clave: 'reportes.ver' }] },
    }
    return json(unaSola ? perfil : [perfil])
  }
  if (pathname === '/rest/v1/promo_trivia') return json(trivias)
  if (pathname === '/rest/v1/promo_participacion') {
    const desde = Number(searchParams.get('offset') ?? 0)
    return json(desde ? [] : participaciones)
  }
  if (pathname === '/rest/v1/rpc/guardar_promo_trivia' && metodo === 'POST') {
    const fila = { ...cuerpo.p, id: cuerpo.p_id, creado_en: ahora, actualizado_en: new Date().toISOString() }
    trivias = [fila, ...trivias.filter((t) => t.id !== cuerpo.p_id)]
    return json(fila)
  }
  if (pathname === '/rest/v1/rpc/promo_premio_entregado' && metodo === 'POST') {
    const p = participaciones.find((x) => x.id === cuerpo.p_id)
    if (p) p.entregado_en = cuerpo.p_entregado ? new Date().toISOString() : null
    return json(p)
  }
  if (pathname.startsWith('/storage/')) return json({ Key: 'promos/x.jpg' })
  if (pathname.startsWith('/rest/v1/rpc/')) return json(null)
  return json(unaSola ? null : [])
}

window.history.replaceState(null, '', '/promos/trivias')
await import('/src/main.tsx')
