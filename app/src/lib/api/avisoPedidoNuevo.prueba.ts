import { describe, expect, it } from 'vitest'
import { armarMailPedidoNuevo, type DatosDelPedidoNuevo } from '../../../../supabase/functions/enviar-factura/reglas.ts'

/* El mail al local cuando entra un pedido de la tienda (09/12). */

const base: DatosDelPedidoNuevo = {
  numero: 'GR-MXEOEF8W575',
  cliente: 'Ana Pérez',
  contacto: '3755 123456',
  entrega: 'envio',
  destino: 'Mburucuyá 2241, Oberá',
  pagado: true,
  lineas: [
    { nombre: 'Cidar Perros 6 a 12 kg', cantidad: 1, importe: 18800 },
    { nombre: 'Balanceado <x20kg>', cantidad: 2, importe: 129200 },
  ],
  total: 148000,
  comercio: 'Agroveterinaria Gross',
  domicilio: 'Av. Libertad 315, Oberá',
  telefono: '3755-421829',
  logo: 'https://empresa.agroveterinariagross.com.ar/marca/correo-isotipo-blanco.png',
}

describe('el mail de pedido web nuevo', () => {
  it('el asunto dice el número y el total', () => {
    const m = armarMailPedidoNuevo(base)
    expect(m.asunto).toBe('Pedido web nuevo GR-MXEOEF8W575 · $ 148.000,00')
  })

  it('trae cliente, contacto, entrega, productos y si está pagado', () => {
    const { texto } = armarMailPedidoNuevo(base)
    expect(texto).toContain('Cliente: Ana Pérez')
    expect(texto).toContain('Contacto: 3755 123456')
    expect(texto).toContain('Entrega: Con envío a Mburucuyá 2241, Oberá')
    expect(texto).toContain('2 × Balanceado <x20kg>: $ 129.200,00')
    expect(texto).toContain('Ya está pagado.')
  })

  it('para retirar y sin pagar lo dice', () => {
    const { texto } = armarMailPedidoNuevo({ ...base, entrega: 'retira', destino: '', pagado: false })
    expect(texto).toContain('Entrega: Retira en el local')
    expect(texto).toContain('Lo paga al retirarlo.')
  })

  it('sin contacto no deja el renglón vacío, y sin nombre lo dice', () => {
    const { texto } = armarMailPedidoNuevo({ ...base, contacto: ' ', cliente: '' })
    expect(texto).not.toContain('Contacto:')
    expect(texto).toContain('Cliente: Sin nombre')
  })

  it('escapa lo que viene del pedido en el HTML y no lleva enlaces', () => {
    const { html } = armarMailPedidoNuevo({ ...base, cliente: '<script>x</script>' })
    expect(html).not.toContain('<script>x')
    expect(html).toContain('&lt;script&gt;')
    expect(html).toContain('Balanceado &lt;x20kg&gt;')
    expect(html).not.toMatch(/<a\s/)
  })
})
