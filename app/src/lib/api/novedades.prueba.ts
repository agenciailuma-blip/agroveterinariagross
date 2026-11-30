import { describe, expect, it } from 'vitest'
import { armarMailNovedad, type DatosDeLaNovedad } from '../../../../supabase/functions/enviar-factura/reglas.ts'
import { diasDesdeTexto, enlaceValido } from '@/lib/api/novedades'

const base: DatosDeLaNovedad = {
  tipo: 'reposicion',
  productos: ['Pipeta Frontline 10-20 kg'],
  enlaceResena: 'https://g.page/r/abc/review',
  enlaceTienda: 'https://tienda.ejemplo.com.ar',
  enlaceBaja: 'https://empresa.agroveterinariagross.com.ar/baja.html?t=0b6f7a3e-6a1c-4d2b-9f0e-1a2b3c4d5e6f',
  comercio: 'Agroveterinaria Gross',
  domicilio: 'Av. Libertad 123, Oberá',
  telefono: '3755 000000',
  logo: 'https://gross-sistema.pages.dev/marca/correo-isotipo-blanco.png',
  respondible: false,
}

describe('los mails de novedades', () => {
  it('el de reposición nombra el producto, trae el botón a la tienda y la baja', () => {
    const m = armarMailNovedad(base)
    expect(m.asunto).toBe('¿Se te está por terminar Pipeta Frontline 10-20 kg? · Agroveterinaria Gross')
    expect(m.html).toContain('Pipeta Frontline 10-20 kg')
    expect(m.html).toContain('href="https://tienda.ejemplo.com.ar"')
    expect(m.html).toContain('No quiero recibir más novedades')
    expect(m.html).toContain(base.enlaceBaja)
    expect(m.texto).toContain(`No quiero recibir más novedades: ${base.enlaceBaja}`)
    expect(m.texto).toContain('También lo conseguís en el local, en Av. Libertad 123, Oberá.')
  })

  it('con varios productos, el asunto es general y van todos', () => {
    const m = armarMailNovedad({ ...base, productos: ['Alimento 15 kg', 'Pipeta'] })
    expect(m.asunto).toContain('lo que compraste')
    expect(m.texto).toContain('· Alimento 15 kg')
    expect(m.texto).toContain('· Pipeta')
  })

  it('sin enlace de tienda no hay botón', () => {
    const m = armarMailNovedad({ ...base, enlaceTienda: '' })
    expect(m.html).not.toContain('Pedilo en la tienda')
  })

  it('el de reseña lleva el enlace de reseñas y no lista productos', () => {
    const m = armarMailNovedad({ ...base, tipo: 'resena', productos: [] })
    expect(m.asunto).toBe('¿Cómo te fue con tu compra? · Agroveterinaria Gross')
    expect(m.html).toContain('href="https://g.page/r/abc/review"')
    expect(m.html).toContain('Dejar una reseña')
  })

  it('no lleva nombre ni importes', () => {
    const m = armarMailNovedad(base)
    expect(m.texto.startsWith('Hola:')).toBe(true)
    expect(m.html).not.toMatch(/\$\s?\d/)
  })

  it('un enlace que no es https no entra en el mail', () => {
    const m = armarMailNovedad({ ...base, enlaceTienda: 'javascript:alert(1)', enlaceBaja: 'http://x.com/"><script>' })
    expect(m.html).not.toContain('javascript:')
    expect(m.html).not.toContain('<script>')
    expect(m.html).not.toContain('Pedilo en la tienda')
  })

  it('escapa el nombre del producto', () => {
    const m = armarMailNovedad({ ...base, productos: ['<b>Collar</b>'] })
    expect(m.html).toContain('&lt;b&gt;Collar&lt;/b&gt;')
  })
})

describe('la configuración de novedades', () => {
  it('los enlaces tienen que ser https (o vacíos)', () => {
    expect(enlaceValido('')).toBe(true)
    expect(enlaceValido('https://g.page/r/abc')).toBe(true)
    expect(enlaceValido('http://g.page/r/abc')).toBe(false)
    expect(enlaceValido('g.page/r/abc')).toBe(false)
  })

  it('los días: vacío es sin recordatorio; de 1 a 730, enteros', () => {
    expect(diasDesdeTexto('')).toBeNull()
    expect(diasDesdeTexto('30')).toBe(30)
    expect(diasDesdeTexto('0')).toBe('invalido')
    expect(diasDesdeTexto('731')).toBe('invalido')
    expect(diasDesdeTexto('7.5')).toBe('invalido')
  })
})
