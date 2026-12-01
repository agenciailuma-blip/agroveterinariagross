import { describe, expect, it } from 'vitest'
import {
  armarMailDeCuenta,
  armarMailNovedad,
  armarMailPedidoWeb,
  type DatosDeLaNovedad,
  type DatosDelMailDeCuenta,
} from '../../../../supabase/functions/enviar-factura/reglas.ts'
import { interpretarErrorDeLaBase, interpretarPedido } from '../../../../supabase/functions/api-tienda/reglas.ts'
import { aliasValido, cuitValido } from '@/lib/api/novedades'

/*
  La segunda etapa de los mails (01/12): lo que pide la tienda. Las
  rutas nuevas de la puerta, los mails de cuenta, las novedades con
  productos y los datos para transferir.
*/

const CLAVE = 'gross_ClaveDePruebaQueNoEsReal0123456789abcdefghi'
const pedir = (ruta: string, metodo = 'GET') =>
  interpretarPedido(metodo, new URL(`https://ejemplo.supabase.co/api-tienda${ruta}`), `Bearer ${CLAVE}`)

describe('las rutas nuevas de la API', () => {
  it('POST /mails pasa con el cuerpo como p_mail y contesta 202', () => {
    expect(pedir('/mails', 'POST')).toEqual({
      tipo: 'pedido', funcion: 'api_tienda_mail', clave: CLAVE, parametro: 'p_mail', extra: {}, aceptado: true,
    })
  })

  it('los eventos llevan el tipo del camino', () => {
    for (const t of ['cuenta-nueva', 'carrito', 'producto-visto']) {
      expect(pedir(`/eventos/${t}`, 'POST')).toMatchObject({ funcion: 'api_tienda_evento', extra: { p_tipo: t } })
    }
    expect(pedir('/eventos/otro', 'POST')).toMatchObject({ tipo: 'error', codigo: 'ruta_desconocida' })
  })

  it('baja y alta por POST; un contacto por GET', () => {
    expect(pedir('/contactos/baja', 'POST')).toMatchObject({ funcion: 'api_tienda_contacto', extra: { p_accion: 'baja' } })
    expect(pedir('/contactos/alta', 'POST')).toMatchObject({ funcion: 'api_tienda_contacto', extra: { p_accion: 'alta' } })
    expect(pedir('/contactos/ana%2Bx%40ejemplo.com')).toEqual({
      tipo: 'consulta', funcion: 'api_tienda_contacto_estado', argumentos: { p_clave: CLAVE, p_email: 'ana+x@ejemplo.com' },
    })
    // «baja» por GET no es un mail que se consulta: es el camino de la baja con otro método.
    expect(pedir('/contactos/baja')).toMatchObject({ tipo: 'error', codigo: 'metodo_no_permitido' })
  })

  it('GET /transferencia', () => {
    expect(pedir('/transferencia')).toEqual({
      tipo: 'consulta', funcion: 'api_tienda_transferencia', argumentos: { p_clave: CLAVE },
    })
    expect(pedir('/transferencia', 'POST')).toMatchObject({ tipo: 'error', codigo: 'metodo_no_permitido' })
  })

  it('los errores nuevos de la base', () => {
    expect(interpretarErrorDeLaBase({ code: 'PT429', message: 'demasiados_mails' })).toEqual({ estado: 429, codigo: 'demasiados_mails' })
    for (const c of ['tipo_invalido', 'email_invalido', 'falta_enlace', 'enlace_invalido', 'datos_invalidos']) {
      expect(interpretarErrorDeLaBase({ code: 'PT400', message: c })).toMatchObject({ estado: 400, codigo: c })
    }
  })
})

const COMERCIO = {
  comercio: 'Agroveterinaria Gross',
  domicilio: 'Av. Libertad 123, Oberá',
  telefono: '3755 400000',
  logo: 'https://ejemplo.com/logo.png',
  respondible: true,
}

describe('los mails de cuenta', () => {
  const base: DatosDelMailDeCuenta = {
    tipo: 'verificacion', nombre: 'Ana', enlace: 'https://tienda.ejemplo.com.ar/verificar?t=abc',
    codigo: '', pedido: '', estado: '', fecha: '', ...COMERCIO,
  }

  it('verificación: botón con el enlace y sin baja', () => {
    const m = armarMailDeCuenta(base)
    expect(m.asunto).toBe('Confirmá tu correo · Agroveterinaria Gross')
    expect(m.texto).toContain('Hola, Ana:')
    expect(m.html).toContain('href="https://tienda.ejemplo.com.ar/verificar?t=abc"')
    expect(m.html).not.toContain('No quiero recibir más novedades')
  })

  it('contraseña: avisa que si no lo pidió no cambia nada', () => {
    const m = armarMailDeCuenta({ ...base, tipo: 'contrasena' })
    expect(m.texto).toContain('Elegir una contraseña nueva: https://tienda.ejemplo.com.ar/verificar?t=abc')
    expect(m.texto).toContain('tu contraseña sigue igual')
  })

  it('arrepentimiento: con la compra y el número de trámite', () => {
    const m = armarMailDeCuenta({ ...base, tipo: 'arrepentimiento', enlace: '', pedido: 'GR-1', codigo: 'ARR-77' })
    expect(m.texto).toContain('Recibimos tu pedido de arrepentimiento de la compra GR-1.')
    expect(m.texto).toContain('Número de trámite: ARR-77')
    expect(m.html).not.toContain('<a href')
  })

  it('cambio de estado del arrepentimiento: el estado que manda la tienda, escapado', () => {
    const m = armarMailDeCuenta({ ...base, tipo: 'arrepentimiento_estado', estado: 'Aprobado <ok>' })
    expect(m.texto).toContain('cambió de estado: Aprobado <ok>.')
    expect(m.html).toContain('Aprobado &lt;ok&gt;')
  })

  it('un enlace que no es https no va en el botón', () => {
    const m = armarMailDeCuenta({ ...base, enlace: 'javascript:alert(1)' })
    expect(m.html).not.toContain('javascript:')
  })
})

describe('las novedades con productos', () => {
  const base: DatosDeLaNovedad = {
    tipo: 'bienvenida', productos: [], enlaceResena: '', enlaceTienda: 'https://tienda.ejemplo.com.ar',
    enlaceBaja: 'https://empresa.ejemplo.com.ar/baja.html?t=x', ...COMERCIO,
  }
  const fichas = [
    { nombre: 'Alimento Perro 15 kg', imagen: 'https://img.ejemplo.com/a.jpg', enlace: 'https://tienda.ejemplo.com.ar/producto/erp-1' },
    { nombre: 'Pipeta <gato>', imagen: null, enlace: null },
  ]

  it('bienvenida con cupón; sin cupón, sin cuadro', () => {
    const con = armarMailNovedad({ ...base, cupon: 'BIENVENIDA10' })
    expect(con.texto).toContain('BIENVENIDA10')
    expect(con.html).toContain('No quiero recibir más novedades')
    const sin = armarMailNovedad({ ...base, cupon: '<script>' })
    expect(sin.html).not.toContain('script')
  })

  it('carrito: primero y segundo recordatorio, con foto y botón a cada producto', () => {
    const uno = armarMailNovedad({ ...base, tipo: 'carrito', fichas, enlaceCarrito: 'https://tienda.ejemplo.com.ar/carrito', etapa: 1 })
    expect(uno.asunto).toBe('Te quedó algo en el carrito · Agroveterinaria Gross')
    expect(uno.html).toContain('src="https://img.ejemplo.com/a.jpg"')
    expect(uno.html).toContain('href="https://tienda.ejemplo.com.ar/producto/erp-1"')
    expect(uno.html).toContain('Pipeta &lt;gato&gt;')
    expect(uno.html).toContain('href="https://tienda.ejemplo.com.ar/carrito"')
    const dos = armarMailNovedad({ ...base, tipo: 'carrito', fichas, etapa: 2 })
    expect(dos.asunto).toBe('¿Seguís con tu carrito? · Agroveterinaria Gross')
    // Sin enlace al carrito, el botón va a la tienda.
    expect(dos.html).toContain('href="https://tienda.ejemplo.com.ar"')
  })

  it('producto visto: el nombre en el asunto', () => {
    const m = armarMailNovedad({ ...base, tipo: 'visto', fichas: [fichas[0]] })
    expect(m.asunto).toBe('¿Te sigue interesando Alimento Perro 15 kg? · Agroveterinaria Gross')
  })
})

describe('los datos para transferir', () => {
  const WEB = {
    aviso: 'recibido' as const, numero: 'GR-1', receptor: '', entrega: 'envio' as const, pagado: false, destino: '',
    lineas: [{ nombre: 'Bravecto', cantidad: 1, importe: 40000 }], total: 40000, reintegro: 0, ...COMERCIO,
    transferencia: { titular: 'Gross SRL', cuit: '30-12345678-9', alias: 'gross.agro' },
  }

  it('en «recibido» sin pagar: alias, titular y CUIT', () => {
    const m = armarMailPedidoWeb(WEB)
    expect(m.texto).toContain('Para transferir:\nAlias: gross.agro\nTitular: Gross SRL\nCUIT: 30-12345678-9')
    expect(m.html).toContain('gross.agro')
  })

  it('pagado, en otro aviso o sin alias: no van', () => {
    expect(armarMailPedidoWeb({ ...WEB, pagado: true }).texto).not.toContain('Para transferir')
    expect(armarMailPedidoWeb({ ...WEB, aviso: 'listo' }).texto).not.toContain('Para transferir')
    expect(armarMailPedidoWeb({ ...WEB, transferencia: { ...WEB.transferencia, alias: '' } }).texto).not.toContain('Para transferir')
    expect(armarMailPedidoWeb({ ...WEB, transferencia: null }).texto).not.toContain('Para transferir')
  })

  it('CUIT y alias en Configuración', () => {
    expect(cuitValido('30-12345678-9')).toBe(true)
    expect(cuitValido('30123456789')).toBe(true)
    expect(cuitValido('')).toBe(true)
    expect(cuitValido('3012345678')).toBe(false)
    expect(aliasValido('gross.agro')).toBe(true)
    expect(aliasValido('corto')).toBe(false)
    expect(aliasValido('con espacio')).toBe(false)
  })
})

describe('el cupón de bienvenida en Configuración', () => {
  it('letras, números, guion y guion bajo', async () => {
    const { cuponValido } = await import('@/lib/api/novedades')
    expect(cuponValido('BIENVENIDA10')).toBe(true)
    expect(cuponValido('')).toBe(true)
    expect(cuponValido('10% OFF')).toBe(false)
  })
})
