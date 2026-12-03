import { describe, expect, it } from 'vitest'
import {
  cambiarTipo,
  contarAciertos,
  enlaceWhatsapp,
  faltaEnAlimento,
  faltaEnDatos,
  faltaEnPregunta,
  normalizarWhatsapp,
  opcionesDe,
  pausasDelGiro,
  proporcionRaspada,
  preguntaVacia,
  slugDesde,
  slugValido,
  whatsappLegible,
  type Pregunta,
} from './trivia'

const SI_NO: Pregunta = { tipo: 'si_no', texto: '¿Come chocolate?', correcta: 1, acierto: 'Bien', error: 'No' }
const VARIAS: Pregunta = {
  tipo: 'opciones',
  texto: '¿Qué porcentaje?',
  opciones: ['50 %', '75 %', '100 %'],
  correcta: 2,
  acierto: '',
  error: '',
}

describe('el WhatsApp', () => {
  it('se compara igual que en la base', () => {
    for (const n of ['3755123456', '03755 123456', '+54 9 3755 12-3456', '5493755123456', '(3755) 123-456']) {
      expect(normalizarWhatsapp(n)).toBe('3755123456')
    }
  })
  it('abre el chat con el 549 delante', () => {
    expect(enlaceWhatsapp('3755123456')).toBe('https://wa.me/5493755123456')
  })
  it('se lee con espacios', () => {
    expect(whatsappLegible('3755123456')).toBe('3755 12-3456')
  })
})

describe('los datos de la persona', () => {
  const bien = { nombre: 'Ana', localidad: 'Oberá', whatsapp: '3755 123456', mascota: '' as const, edad: '' as const, alimento: '', consentimiento: true }
  it('con todo, sigue', () => expect(faltaEnDatos(bien)).toBeNull())
  it('pide nombre, localidad, un WhatsApp creíble y la casilla', () => {
    expect(faltaEnDatos({ ...bien, nombre: ' ' })).toMatch(/nombre/)
    expect(faltaEnDatos({ ...bien, localidad: '' })).toMatch(/localidad/)
    expect(faltaEnDatos({ ...bien, whatsapp: '1234' })).toMatch(/WhatsApp/)
    expect(faltaEnDatos({ ...bien, whatsapp: '3755 15 123456' })).toMatch(/sobra/)
    expect(faltaEnDatos({ ...bien, whatsapp: '+54 9 3755 123456' })).toBeNull()
    expect(faltaEnDatos({ ...bien, whatsapp: '+595 981 123456' })).toBeNull()
    expect(faltaEnDatos({ ...bien, consentimiento: false })).toBeNull()
    expect(faltaEnAlimento('  ')).toMatch(/come/)
    expect(faltaEnAlimento('Balanceado de cachorro')).toBeNull()
  })
})

describe('las preguntas', () => {
  it('sí o no muestra Sí y No', () => expect(opcionesDe(SI_NO)).toEqual(['Sí', 'No']))
  it('cuenta los aciertos', () => {
    expect(contarAciertos([SI_NO, VARIAS], [1, 2])).toBe(2)
    expect(contarAciertos([SI_NO, VARIAS], [0, 2])).toBe(1)
    expect(contarAciertos([SI_NO, VARIAS], [0])).toBe(0)
  })
  it('revisa lo mismo que la base', () => {
    expect(faltaEnPregunta(SI_NO)).toBeNull()
    expect(faltaEnPregunta(VARIAS)).toBeNull()
    expect(faltaEnPregunta({ ...SI_NO, texto: '' })).toMatch(/texto/)
    expect(faltaEnPregunta({ ...VARIAS, opciones: ['a', ''] })).toMatch(/vacía/)
    expect(faltaEnPregunta({ ...VARIAS, opciones: ['a'] })).toMatch(/2 y 6/)
    expect(faltaEnPregunta({ ...VARIAS, correcta: 3 })).toMatch(/correcta/)
    expect(faltaEnPregunta(preguntaVacia('opciones'))).toMatch(/texto/)
  })
  it('cambiar el tipo no deja una correcta imposible', () => {
    const a = cambiarTipo(VARIAS, 'si_no')
    expect(a.opciones).toBeUndefined()
    expect(a.correcta).toBe(0)
    expect(a.texto).toBe(VARIAS.texto)
    expect(cambiarTipo(SI_NO, 'opciones').opciones).toHaveLength(3)
  })
})

describe('la dirección pública', () => {
  it('sale del nombre, sin acentos ni espacios', () => {
    expect(slugDesde('  Evento de Diciembre — Oberá ')).toBe('evento-de-diciembre-obera')
    expect(slugValido('evento-de-diciembre-obera')).toBe(true)
  })
  it('no acepta mayúsculas, espacios ni guiones sueltos', () => {
    expect(slugValido('Evento')).toBe(false)
    expect(slugValido('a b')).toBe(false)
    expect(slugValido('-ab')).toBe(false)
    expect(slugValido('ab')).toBe(false)
  })
})

describe('el final', () => {
  it('el giro arranca rápido, frena de a poco y dura unos segundos', () => {
    const p = pausasDelGiro()
    expect(p[0]).toBeLessThan(p[p.length - 1])
    expect(p.every((x, i) => i === 0 || x >= p[i - 1])).toBe(true)
    const total = p.reduce((a, b) => a + b, 0)
    expect(total).toBeGreaterThan(2000)
    expect(total).toBeLessThan(4500)
  })
  it('mide cuánto se raspó', () => {
    const datos = new Uint8ClampedArray(4 * 100).fill(255)
    expect(proporcionRaspada(datos, 1)).toBe(0)
    for (let i = 3; i < 200; i += 4) datos[i] = 0
    expect(proporcionRaspada(datos, 1)).toBe(0.5)
  })
})
