import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import { ReporteEquipo } from '@/components/ReporteEquipo'
import { AuthProvider } from '@/auth/AuthProvider'
import '@/index.css'

/*
  Reportes → Equipo, sin iniciar sesión y con datos inventados (ver
  equipo.html). Se reemplaza `fetch`: el pedido a la base contesta con
  vendedores de mentira y nada sale de la computadora. Los números
  cambian con el período, para ver la comparación contra el anterior.
*/

const REF = new URL(import.meta.env.VITE_SUPABASE_URL as string).hostname.split('.')[0]
const USUARIO = '00000000-0000-4000-8000-000000000001'

// Una sesión de mentira (el orden de las tablas se recuerda por usuario).
function b64(o: unknown) {
  return btoa(JSON.stringify(o)).replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_')
}
const exp = Math.floor(Date.now() / 1000) + 86400
const token = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: USUARIO, role: 'authenticated', exp, aud: 'authenticated' })}.firma`
localStorage.setItem(
  `sb-${REF}-auth-token`,
  JSON.stringify({
    access_token: token, refresh_token: 'falso', token_type: 'bearer', expires_in: 86400, expires_at: exp,
    user: { id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' },
  }),
)
const PERFIL = {
  id: USUARIO, nombre: 'Vista de prueba', email: 'vista@ejemplo.com', activo: true,
  rol: { nombre: 'Administrador', rol_permiso: [{ permiso_clave: 'reportes.ver' }, { permiso_clave: 'ventas.ver_todas' }] },
}

const GENTE = [
  { id: 'v1', nombre: 'Lucas Peripichay', rol: 'Vendedor', compartida: false, peso: 1.4 },
  { id: 'v2', nombre: 'Ruben Miño', rol: 'Cajero', compartida: false, peso: 1.2 },
  { id: 'v3', nombre: 'José Quipildor', rol: 'Vendedor', compartida: false, peso: 0.7 },
  { id: 'v4', nombre: 'Facundo Sosa de la Fuente Valenzuela', rol: 'Vendedor de calle', compartida: false, peso: 0.2 },
  { id: 'v5', nombre: 'Mostrador 1 y 2', rol: 'Vendedor', compartida: true, peso: 0.05 },
  { id: null, nombre: null, rol: null, compartida: false, peso: 0.1 },
]

const dias = (d: string, h: string) => Math.round((Date.parse(h) - Date.parse(d)) / 86_400_000) + 1
const lunes = (f: string) => {
  const d = new Date(`${f}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7))
  return d.toISOString().slice(0, 10)
}

function equipo(desde: string, hasta: string) {
  const n = Math.max(0, dias(desde, hasta))
  const factor = hasta >= '2026-12-21' ? 1.1 : 1
  const vendedores = GENTE.map((g, i) => {
    const ventas = Math.round(n * 30 * g.peso * factor)
    const cobrado = ventas * (25_000 + i * 9_000)
    return {
      id: g.id, nombre: g.nombre, rol: g.rol, compartida: g.compartida,
      ventas, cobrado, devuelto: i === 1 ? 18_800 : 0, devoluciones: i === 1 ? 1 : 0,
      renglones: Math.round(ventas * (1.6 + i * 0.3)), dias: Math.min(n, Math.round(n * 0.8)),
      clientes: Math.round(ventas / 12), ventas_con_cliente: Math.round(ventas / 8),
      a_cuenta: Math.round(cobrado * 0.08), anuladas: i % 3, anulado: (i % 3) * 22_000,
      borradores: i === 0 ? 2 : 0, en_borrador: i === 0 ? 61_000 : 0,
      con_costo: Math.round(cobrado * (i === 2 ? 0.7 : 0.3)), costo: Math.round(cobrado * (i === 2 ? 0.7 : 0.3) * 0.72),
      rebajas: g.id ? 4 + i : 0, rebajado: g.id ? (4 + i) * 3_500 : 0, subas: i === 0 ? 2 : 0,
    }
  })
  const semanas: { vendedor_id: string | null; semana: string; vendido: number }[] = []
  for (let f = desde; f <= hasta; f = new Date(Date.parse(f) + 7 * 86_400_000).toISOString().slice(0, 10)) {
    GENTE.forEach((g, i) => semanas.push({ vendedor_id: g.id, semana: lunes(f), vendido: Math.round(800_000 * g.peso * (1 + ((i + f.charCodeAt(9)) % 4) / 5)) }))
  }
  const horas = GENTE.flatMap((g) =>
    [1, 2, 3, 4, 5, 6].flatMap((dia) =>
      Array.from({ length: 12 }, (_, k) => 8 + k)
        .filter((h) => dia < 6 || h < 13)
        .map((hora) => ({ vendedor_id: g.id, dia, hora, ventas: Math.max(0, Math.round(g.peso * 6 - Math.abs(hora - 11) + (dia % 3))) })),
    ),
  ).filter((h) => h.ventas > 0)
  const categorias = GENTE.flatMap((g) =>
    ['Farmacia', 'Alimentos balanceados para mascotas', 'Agro', null].map((categoria, i) => ({ vendedor_id: g.id, categoria, importe: Math.round(1_000_000 * g.peso / (i + 1)) })),
  )
  const productos = GENTE.flatMap((g) =>
    Array.from({ length: 10 }, (_, i) => ({
      vendedor_id: g.id,
      descripcion: i === 0 ? 'Alimento perro adulto raza grande 21 kg sabor carne y vegetales' : `Producto de prueba ${i + 1}`,
      cantidad: 30 - i * 2.5,
      importe: Math.round(500_000 * g.peso / (i + 1)),
    })),
  )
  const precios_cambiados = GENTE.filter((g) => g.id).flatMap((g, i) =>
    Array.from({ length: g.id === 'v1' ? 63 : 4 + i }, (_, k) => ({
      vendedor_id: g.id, venta_id: `${g.id}-${k}`, venta: `MOS1-00${1200 + k}`, dia: hasta,
      descripcion: k === 0 ? 'Ivermectina 1% x 500 ml con un nombre largo para ver cómo corta' : `Producto ${k}`,
      cantidad: 1 + (k % 3), precio_lista: 10_000 + k * 500, precio_cobrado: k % 7 === 0 ? 11_000 + k * 500 : 9_000 + k * 500,
      motivo: k % 2 ? 'Cliente de siempre' : null, cambiado_por: k === 3 ? 'Ruben Miño' : null,
      diferencia: (k % 7 === 0 ? -1_000 : 1_000) * (1 + (k % 3)),
    })),
  )
  return { vendedores: vendedores.filter((v) => v.ventas > 0 || v.anuladas > 0), semanas, horas, categorias, productos, precios_cambiados }
}

const original = window.fetch.bind(window)
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
  if (!url.includes(`${REF}.supabase.co`)) return original(entrada, init)
  const { pathname } = new URL(url)
  const unaSola = new Headers(init?.headers).get('Accept')?.includes('vnd.pgrst.object')
  const responder = (d: unknown) => new Response(JSON.stringify(d), { status: 200, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
  if (pathname.startsWith('/auth/')) return responder({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (pathname === '/rest/v1/usuario') return responder(unaSola ? PERFIL : [PERFIL])
  if (!pathname.startsWith('/rest/v1/rpc/')) return responder(unaSola ? null : [])
  const cuerpo = init?.body ? (JSON.parse(String(init.body)) as Record<string, string>) : {}
  const datos = pathname.endsWith('/rpc/reporte_equipo_vendedores') ? equipo(cuerpo.p_desde, cuerpo.p_hasta) : null
  return new Response(JSON.stringify(datos), { status: 200, headers: { 'Content-Type': 'application/json' } })
}

const cliente = new QueryClient({ defaultOptions: { queries: { staleTime: Infinity, retry: false } } })

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cliente}>
    <AuthProvider>
    <BrowserRouter>
      <main className="mx-auto max-w-6xl p-4 sm:p-6">
        <ReporteEquipo parte="veterinaria" />
      </main>
    </BrowserRouter>
    </AuthProvider>
  </QueryClientProvider>,
)
