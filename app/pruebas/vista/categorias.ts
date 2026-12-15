/*
  Base y sesión de mentira para mirar Productos › Categorías (ver categorias.html).

  Antes de cargar el sistema se reemplaza `fetch`: todo pedido a la base
  contesta con datos inventados y nada sale de la computadora. Las
  funciones de categorías imitan a las de la base (nombre repetido, dos
  niveles, quitar sólo una vacía) para poder probar la pantalla entera.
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

type Cat = { id: string; nombre: string; padre_id: string | null; orden: number }
const categorias: Cat[] = [
  { id: 'far', nombre: 'Farmacia', padre_id: null, orden: 10 },
  { id: 'ali', nombre: 'Alimentos', padre_id: null, orden: 20 },
  { id: 'ant', nombre: 'Antiparasitarios', padre_id: null, orden: 30 },
  { id: 'hig', nombre: 'Higiene y cuidado', padre_id: null, orden: 40 },
  { id: 'acc', nombre: 'Accesorios', padre_id: null, orden: 50 },
  { id: 'agr', nombre: 'Agro y fitosanitarios', padre_id: null, orden: 60 },
  { id: 'var', nombre: 'Varios', padre_id: null, orden: 0 },
  { id: 'sec', nombre: 'Alimento seco para perros adultos de raza grande', padre_id: 'ali', orden: 10 },
]
const productos = new Map<string, number>([
  ['far', 169], ['ali', 209], ['ant', 126], ['hig', 64], ['acc', 22], ['agr', 59], ['var', 10], ['sec', 40],
])

const normalizar = (t: string) => t.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim()
let siguiente = 1

function json(cuerpo: unknown, estado = 200) {
  return new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
}
const errorDeLaBase = (message: string) => json({ code: 'P0001', message, details: null, hint: null }, 400)

function rpc(nombre: string, p: Record<string, unknown>): Response {
  if (nombre === 'productos_por_categoria') {
    return json([...productos].map(([categoria_id, n]) => ({ categoria_id, productos: n })))
  }
  if (nombre === 'guardar_categoria') {
    const nombreNuevo = String(p.p_nombre ?? '').trim()
    const padre = (p.p_padre_id as string | null) ?? null
    const id = (p.p_id as string | null) ?? null
    if (!nombreNuevo) return errorDeLaBase('Escribí el nombre de la categoría.')
    const madre = padre ? categorias.find((c) => c.id === padre) : null
    if (madre?.padre_id) return errorDeLaBase(`«${madre.nombre}» ya es una subcategoría: no puede tener otras adentro.`)
    const igual = categorias.find((c) => c.padre_id === padre && c.id !== id && normalizar(c.nombre) === normalizar(nombreNuevo))
    if (igual) return errorDeLaBase(`Ya existe «${igual.nombre}»${madre ? ` dentro de «${madre.nombre}»` : ''}.`)
    if (id) {
      const c = categorias.find((x) => x.id === id)!
      c.nombre = nombreNuevo
      c.padre_id = padre
      if (typeof p.p_orden === 'number') c.orden = p.p_orden
      return json(id)
    }
    const nueva = { id: `n${siguiente++}`, nombre: nombreNuevo, padre_id: padre, orden: 10 + Math.max(0, ...categorias.filter((c) => c.padre_id === padre).map((c) => c.orden)) }
    categorias.push(nueva)
    return json(nueva.id)
  }
  if (nombre === 'mover_productos_de_categoria') {
    const n = productos.get(p.p_origen as string) ?? 0
    productos.set(p.p_destino as string, (productos.get(p.p_destino as string) ?? 0) + n)
    productos.delete(p.p_origen as string)
    return json(n)
  }
  if (nombre === 'quitar_categoria') {
    const i = categorias.findIndex((c) => c.id === p.p_id)
    if (categorias.some((c) => c.padre_id === p.p_id)) return errorDeLaBase('Tiene subcategorías: primero quitalas o pasalas a otra.')
    if (productos.get(p.p_id as string)) return errorDeLaBase('Tiene productos: primero pasalos a otra categoría.')
    categorias.splice(i, 1)
    return json(null)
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
      rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'productos.ver' }, { permiso_clave: 'productos.editar' }] },
    }
    return json(unaSola ? perfil : [perfil])
  }
  if (pathname === '/rest/v1/categoria') return json(categorias.map((c) => ({ ...c })))
  if (pathname.startsWith('/rest/v1/rpc/')) {
    const cuerpo = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {}
    return rpc(pathname.replace('/rest/v1/rpc/', ''), cuerpo)
  }
  return json(unaSola ? null : [])
}

window.history.replaceState(null, '', '/productos/categorias')
await import('/src/main.tsx')
