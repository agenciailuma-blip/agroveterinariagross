---
estado: hecho (30/11)
tamaño: grande (función de mails y base)
---

# Los mails de los pedidos de la tienda, todos desde el sistema

Decidido con Gross el 27/11: **todo mail al comprador lo manda el sistema**; la tienda es sólo el
punto de contacto y no manda mails (ver `docs/10 · Las decisiones que no se revisan.md`). Hasta hoy
el sistema mandaba sólo la factura, y el «recibimos tu pedido» lo mandaba la tienda (el 30/11 no le
llegó a José porque la tienda lo tenía apagado). Pedido del 30/11: sumar «listo para retirar».

## Los mails

| Mail | Cuándo sale |
|---|---|
| Recibimos tu pedido | Apenas entra el pedido de la tienda |
| Tu pedido está listo para retirar | Al marcarlo *Preparado*, si es para retirar |
| Tu pedido salió | Al marcarlo *Entregado*, si es con envío |
| Retiraste tu pedido | Al marcarlo *Entregado*, si es para retirar: la constancia de que pagó y retiró, con el detalle y «Pagado» si la venta está cobrada (sumado el 30/11: con proforma no salía ningún mail) |
| La factura | Como hoy, sin cambios |
| Tu pedido se canceló | Al cancelarlo; si pagó en la web, dice cuánto se le devuelve |

- Sólo si el comprador dejó mail y el envío está prendido en Configuración. Cada uno sale **una sola
  vez** por pedido.
- Mismo diseño que el de la factura. Los de pedido llevan los productos, cantidades y el total; si
  no lo pagó en la web, «Lo pagás al retirarlo». Al pie, dirección y teléfono del local.
- Lo ya pasado no se manda (ni a José ni a los pedidos anteriores).

## Cómo

- **Lo dispara la base, no la pantalla:** al entrar el pedido o cambiar de estado se anota el mail
  que corresponde en una tabla nueva (`pedido_tienda_mail`: pedido, tipo, estado, error, uno por
  tipo) y la base le avisa a la función de mails. Así anda **con la versión que ya tienen las PC**:
  no hace falta versión nueva para el local.
- `enviar-factura` suma un caso que manda los mails anotados pendientes. Lo que manda lo saca de la
  base, no de quien llama, y no repite: llamarla de más no manda nada de más.
- Si Resend no lo toma, se reintenta solo cada 10 minutos, hasta 3 veces. Queda anotado con el
  error (se puede consultar; en pantalla no se muestra en esta vuelta).
- `reglas.ts`: los textos de cada mail, con pruebas.
- `docs/api-tienda.md`: la tienda no manda mails al comprador; el sistema manda todos.

## Lo que no cambia

La factura sale igual que hoy. La tienda sigue viendo los estados en `GET /pedidos/{numero}`.
