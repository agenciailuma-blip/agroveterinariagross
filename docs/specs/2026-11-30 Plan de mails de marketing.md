---
estado: borrador con decisiones (30/11)
tamaño: grande (base, API de la tienda, mails, datos personales)
---

> **Decidido por Francisco el 30/11:**
> - **La lista:** compradores que dejaron su mail + suscriptos de la tienda, con baja de un clic en
>   cada mail.
> - **Los cupones los maneja la tienda.** El sistema sólo los pone en el mail. Propuesta para eso: un
>   código por campaña (bienvenida, reactivación) cargado en Configuración, que la tienda crea y
>   controla (un uso por comprador). Si la tienda prefiere códigos personales, los manda junto con
>   la suscripción.
> - **Las campañas manuales** (oferta de la semana, recomendados, últimas unidades) **quedan en la
>   tienda**, por push y WhatsApp, sin mail.
> - **Todo junto:** las tres etapas en un solo pedido. Lo de «Por etapas» queda como orden de
>   trabajo interno, no de entrega.
>
> Lo que la sección «Piezas» dice de cupones en el sistema (punto 3) queda reemplazado por lo de
> arriba.
>
> **Visto en el panel de la tienda el 30/11** (homologacion.agroveterinariagross.com.ar/admin): la
> tienda ya tiene cupones (monto o %, mínimo, usos por cliente, exclusivo de bienvenida), beneficio
> de bienvenida, carrito abandonado, «producto visitado», campañas por mail y push, y compras
> programadas con recordatorio por WhatsApp y push. Además manda mails de cuenta (verificación,
> contraseña) y de arrepentimiento. **La tienda va a apagar todos sus mails**, así que el sistema
> los toma todos, incluidos los de cuenta (a pedido de la tienda). El recordatorio de reposición
> convive con las compras programadas: a quien tiene una programada no se le manda. El contrato
> con la tienda: [`mails-tienda.md`](../mails-tienda.md).

# Plan de mails de marketing

Pedido del 30/11: bienvenida, carrito abandonado, postcompra y fidelización, y reactivación. Sigue
la decisión del 27/11: **todo mail al comprador lo manda el sistema**; la tienda le pasa al sistema
lo que pasa del lado de ella.

## De dónde se parte

- Ya andan los avisos del pedido (recibido, listo, salió, cancelado) y la factura: una cola en la
  base, una función que manda por Resend, reintentos. Es la pieza que se reusa.
- El sistema ya sabe qué compró cada uno y cuándo (local, tienda y mayorista).
- **El sistema no sabe** quién se suscribió en la tienda ni qué hay en un carrito: eso pasa sólo en
  la tienda. Tampoco hay cupones, ni consentimiento para promociones, ni baja.
- De 2.571 clientes, **27 tienen mail**. La lista va a crecer casi toda desde la tienda.
- No hay marca de productos que no se pueden promocionar (medicamentos con receta, fitosanitarios
  con receta agronómica).

## Lo que cambia respecto de los avisos

Un aviso del pedido es parte de la compra. Un mail de marketing no, y tiene reglas propias:

1. **Sólo a quien puede recibirlo, y con baja en cada mail.** La Ley 25.326 da derecho a pedir la
   baja gratis; la baja tiene que andar con un clic y respetarse en todos los mails de marketing
   (no en los del pedido).
2. **Otro remitente.** Si muchos marcan un mail de promoción como spam, no tiene que arrastrar a la
   factura. Se usa un subdominio aparte (por ejemplo `novedades.agroveterinariagross.com.ar`): lo
   tiene que dar de alta quien maneja el dominio.
3. **Topes:** no más de un mail de marketing cada 3 días por persona, aunque coincidan dos flujos.
4. **Productos que no se promocionan:** se marcan en la ficha y nunca aparecen en un mail ni en
   «productos sugeridos».

## Los flujos

| Flujo | Se dispara | Mails | Quién sabe el dato |
|---|---|---|---|
| Bienvenida | Al suscribirse en la tienda | 1: bienvenida + cupón de primera compra. 2 (a los 3 días, si no compró): destacados | La tienda avisa la suscripción |
| Carrito abandonado | Carrito con mail y sin compra | 1: a las 3 h. 2: al otro día, con envío/dudas o incentivo | La tienda avisa el carrito |
| Postcompra | Pedido entregado | Gracias + pedir reseña (a los 7 días) + complementarios | El sistema |
| **Recordatorio de reposición** (propuesto) | Se acerca la fecha de volver a comprar | «Se te está terminando…» con el producto para repetir | El sistema |
| Reactivación | Sin compras hace 60–90 días | 1 con cupón; si no vuelve, nada más | El sistema |

**El recordatorio de reposición es el que más rinde en una agroveterinaria:** una pipeta mensual,
el comprimido de 12 semanas, la bolsa de alimento que dura un mes. Cada producto lleva «cada
cuántos días se repone» (se carga por categoría y se ajusta por producto); el sistema avisa unos
días antes. Reemplaza buena parte de la reactivación con un motivo concreto.

**Reseñas:** lo más útil para un local es la reseña en Google (Maps), con un enlace directo. Si la
tienda tiene reseñas propias, se puede apuntar a la del producto.

**Seguimiento de envío:** «salió» ya existe. Si el envío va por correo con número de seguimiento,
hay que sumar ese número al pedido (hoy no se guarda).

## Piezas que hacen falta

1. **Contactos y consentimiento:** quién puede recibir marketing, desde cuándo y de dónde vino
   (tienda, mostrador); la baja con un clic y su página.
2. **La cola de mails, generalizada:** la de los avisos sirve para todos (tipo, cuándo sale, topes).
3. **Cupones:** código, descuento, vencimiento, un uso por persona; la tienda lo valida antes de
   cobrar y el pedido llega con el cupón aplicado.
4. **API de la tienda:** avisar una suscripción y un carrito (productos, mail); validar un cupón.
5. **Productos:** «no se promociona» y «se repone cada N días».
6. **Plantillas:** con el mismo diseño de los avisos, con productos con foto y botón a la tienda.

## Por etapas

1. **Lo que ya sabe el sistema:** consentimiento y baja, postcompra (reseña) y recordatorio de
   reposición. No depende de la tienda.
2. **Con cupones:** bienvenida y reactivación. Necesita que la tienda valide cupones.
3. **Con la tienda:** carrito abandonado. Necesita que la tienda mande los carritos.

## Lo que hace falta de otros

- **La tienda:** mandar suscripciones y carritos al sistema, crear los cupones y aceptarlos al
  cobrar, apagar sus mails al comprador.
- **Quien maneja el dominio:** dar de alta el subdominio de novedades en Resend.
- **Gross:** qué productos no se promocionan, cada cuántos días se repone cada categoría, el
  enlace de reseñas de Google, el plan de Resend.

## Costos y riesgos

- **Resend:** el plan gratis llega a 3.000 mails por mes y 100 por día. Con marketing se pasa
  rápido: hay que ir al plan pago (desde unos USD 20 por mes). Lo decide Gross.
- **Supabase:** ya está pasado de cupos en el plan gratis (ver AHORA). Esto suma poco, pero suma.
- **Reputación del remitente:** por eso el subdominio aparte, la baja y los topes.
- **Alcance:** esto es trabajo nuevo, fuera de lo cotizado hasta ahora.
