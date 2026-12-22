import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { BrowserRouter } from 'react-router-dom'
import Mayorista from '@/pages/Mayorista'
import { Dialogos } from '@/components/Dialogo'
import { AuthProvider } from '@/auth/AuthProvider'
import '@/index.css'

/*
  Pedidos mayoristas, sin iniciar sesión y con datos inventados (ver
  mayorista.html). Se reemplaza `fetch`: nada sale de la computadora. Las
  modificaciones se guardan en la memoria de la página.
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
const LOCAL = new URLSearchParams(location.search).has('local')
const permisos = ['mayorista.vender', 'mayorista.ver_stock', 'mayorista.ver_deuda', ...(LOCAL ? ['mayorista.atender', 'mayorista.cambiar_precio'] : [])]
const PERFIL = {
  id: USUARIO, nombre: 'Facundo de prueba', email: 'vista@ejemplo.com', activo: true,
  rol: { nombre: LOCAL ? 'Administrador' : 'Vendedor de calle', rol_permiso: permisos.map((permiso_clave) => ({ permiso_clave })) },
}

const catalogo = [
  ['p1', '1972', 'BALANCEADO CACHORRO x 3', 17500, 84], ['p2', '528', 'BALANCEADO CACHORRO x 7,5', 38623.23, 53],
  ['p3', '2469', 'BALANCEADO ADULTO x 3 SENIOR CORDERO Y LIGHT', 17746.18, 34], ['p4', '900', 'BALANCEADO ADULTO x 15 RAZA GRANDE', 61200, 0],
].map(([producto_id, codigo, nombre, precio, stock]) => ({ producto_id, codigo, nombre, precio, stock, unidades_por_bulto: null, lista_precio_id: 'l1', predeterminada: true }))
const cliente = {
  id: 'c1', nombre: 'PEREYRA DE LA FUENTE MARIA ALEJANDRA', nombre_fantasia: null, tipo_documento_id: 96, numero_documento: '20111222', condicion_iva_id: 5,
  calle: 'Obera', numero: null, localidad: 'BRIO. NORTE', zona: null, ruta: null, telefono: null, email: 'cliente@ejemplo.com', latitud: null, longitud: null,
  cuenta_corriente: true, saldo: 0, vencido: 0, vencimiento_mas_antiguo: null, ultimo_pedido_en: null, ultimo_pedido_numero: null, lista_precio_id: 'l1', lista_nombre: 'Mayorista',
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const pedido = (id: string, numero: number, estado: string): any => ({
  id, numero, estado, cliente_id: 'c1', cliente_nombre: cliente.nombre, cliente_localidad: cliente.localidad, cliente_ruta: null, cliente_domicilio: 'Obera',
  cliente_telefono: null, cliente_email: cliente.email, cliente_condicion_iva_id: 5, vendedor_nombre: 'Facundo de prueba', observaciones: 'Pedido realizado por WhatsApp',
  armado_en: '2026-12-22T12:46:00Z', recibido_en: '2026-12-22T12:46:00Z', confirmado_en: estado === 'confirmado' ? '2026-12-22T13:00:00Z' : null, confirmado_por_nombre: null,
  facturado_en: null, cancelado_en: null, motivo_cancelacion: null, venta_id: null, mail_destinatario: cliente.email, mail_estado: 'enviado', mail_en: '2026-12-22T12:47:00Z',
  cliente_vencido: 0, vencido_autorizado_en: null, cliente_pide_proforma: false, modificado_en: null, modificado_por_nombre: null, revision: 0, propio: !LOCAL,
  lineas: [
    { producto_id: 'p1', codigo: '1972', nombre: 'BALANCEADO CACHORRO x 3', cantidad: 2, precio: 16788.02, precio_lista: 16788.02, stock: 84 },
    { producto_id: 'p2', codigo: '528', nombre: 'BALANCEADO CACHORRO x 7,5', cantidad: 2, precio: 38623.23, precio_lista: 38623.23, stock: 53 },
  ],
})
const pedidos = [pedido('a', 76, 'pendiente'), pedido('b', 73, 'confirmado')]
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function modificar(p: any, lineas: any[], nota: string | null, quien: string) {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  p.lineas = lineas.map((l: any) => {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const antes = p.lineas.find((x: any) => x.producto_id === l.producto_id)
    const c = catalogo.find((x) => x.producto_id === l.producto_id)!
    return { ...(antes ?? { ...c, precio_lista: c.precio }), cantidad: l.cantidad }
  })
  Object.assign(p, { observaciones: nota, modificado_en: new Date().toISOString(), modificado_por_nombre: quien, revision: p.revision + 1 })
}

const cache = new QueryClient({ defaultOptions: { queries: { retry: false } } })
Object.assign(window, {
  modificarDesdeAfuera() {
    modificar(pedidos[0], [{ producto_id: 'p1', cantidad: 9 }], 'Cambió desde el teléfono', 'Facundo Sosa')
    void cache.invalidateQueries()
  },
})

const original = window.fetch.bind(window)
window.fetch = async (entrada: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof entrada === 'string' ? entrada : entrada instanceof URL ? entrada.href : entrada.url
  if (!url.includes(`${REF}.supabase.co`)) return original(entrada, init)
  const { pathname } = new URL(url)
  const unaSola = new Headers(init?.headers).get('Accept')?.includes('vnd.pgrst.object')
  const responder = (d: unknown, status = 200) => new Response(JSON.stringify(d), { status, headers: { 'Content-Type': 'application/json', 'Content-Range': '0-0/*' } })
  if (pathname.startsWith('/auth/')) return responder({ id: USUARIO, aud: 'authenticated', role: 'authenticated', email: 'vista@ejemplo.com' })
  if (pathname === '/rest/v1/usuario') return responder(unaSola ? PERFIL : [PERFIL])
  const cuerpo = init?.body ? JSON.parse(String(init.body)) : {}
  const falla = (message: string) => responder({ message, code: 'P0001' }, 400)
  if (pathname.endsWith('/rpc/mayorista_catalogo')) return responder(catalogo)
  if (pathname.endsWith('/rpc/mayorista_clientes')) return responder([cliente])
  if (pathname.endsWith('/rpc/mayorista_pedidos'))
    return responder(
      cuerpo.p_vista !== 'pendientes' ? [] : pedidos.map((p) => ({ ...p, total: p.lineas.reduce((t: number, l: { cantidad: number; precio: number }) => t + l.cantidad * l.precio, 0) })),
    )
  if (pathname.endsWith('/rpc/mayorista_modificar_pedido')) {
    const p = pedidos.find((x) => x.id === cuerpo.p_id)
    if ('sinSenal' in window) throw new TypeError('Failed to fetch')
    if (p.revision !== cuerpo.p_revision) return falla('El pedido cambió desde que lo abriste. Volvé y miralo antes de modificarlo.')
    modificar(p, cuerpo.p_lineas, cuerpo.p_observaciones, PERFIL.nombre)
    // Guardó, pero la respuesta no llegó.
    if ('seCortaAlContestar' in window) throw new TypeError('Failed to fetch')
    return responder({ id: p.id, numero: p.numero, revision: p.revision })
  }
  if (pathname.endsWith('/rpc/mayorista_confirmar_pedido')) {
    const p = pedidos.find((x) => x.id === cuerpo.p_id)
    if (p.revision !== cuerpo.p_revision) return falla('El vendedor modificó este pedido mientras lo mirabas. Revisalo de nuevo antes de corroborarlo.')
    p.estado = 'confirmado'
    return responder(null)
  }
  return responder(pathname.startsWith('/rest/v1/') && !unaSola ? [] : null)
}

createRoot(document.getElementById('root')!).render(
  <QueryClientProvider client={cache}>
    <AuthProvider>
      <BrowserRouter>
        <main className="mx-auto max-w-6xl p-4 sm:p-6">
          <Mayorista />
        </main>
        <Dialogos />
      </BrowserRouter>
    </AuthProvider>
  </QueryClientProvider>,
)
