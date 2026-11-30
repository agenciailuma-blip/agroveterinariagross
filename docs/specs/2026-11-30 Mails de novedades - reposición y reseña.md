---
estado: en curso (30/11)
tamaño: grande (base, funciones de mails, datos personales)
---

# Mails de novedades: reposición, reseña y baja

Primera etapa del [plan de mails de marketing](2026-11-30%20Plan%20de%20mails%20de%20marketing.md): lo
que el sistema ya sabe, sin esperar a la tienda. Pedido por Francisco el 30/11 («Sí, arrancá»).

## Qué sale

| Mail | A quién | Cuándo |
|---|---|---|
| **Se te está por terminar** | A quien compró un producto que se repone | Entre 5 días antes y 2 días después de la fecha en que se le termina, si no lo volvió a comprar |
| **¿Cómo te fue?** (reseña) | A quien compró | Entre 7 y 14 días después de la compra, con el enlace a las reseñas de Google. Uno cada 90 días por persona |

- **«Compró»:** un pedido de la tienda entregado, o una venta cobrada a un cliente con mail. Los
  clientes mayoristas no reciben estos mails.
- **No se promocionan** los productos con receta ni los fitosanitarios: nunca aparecen.
- **Cada cuántos días se repone:** se carga por categoría (en Configuración) y se puede cambiar en
  la ficha del producto. Sin días, el producto no tiene recordatorio.
- **Topes:** un mail de novedades cada 3 días por persona como mucho; hasta 50 por vuelta y 40 por
  día (el servicio de correo es el mismo de las facturas y no se le puede gastar el cupo). Las
  ventanas («entre 7 y 14 días») hacen que al prenderlo no salga todo lo viejo de golpe.
- **La baja:** cada mail lleva «No quiero recibir más novedades» y los encabezados de baja de un
  clic que leen Gmail y los demás. La baja no frena los mails del pedido ni la factura.
- **Arranca apagado.** Sale recién cuando el local lo prende en Configuración, con el enlace de
  reseñas cargado (sin enlace no sale el de reseña) y los días por categoría.

## Cómo

- **Base:**
  - `contacto_mail`: una fila por dirección, con su marca de «acepta novedades», cuándo se dio de
    baja y una clave al azar para el enlace de baja (el enlace no lleva la dirección).
  - `mail_novedad`: la cola de estos mails, con el mismo ciclo que la de los avisos del pedido
    (pendiente, enviando, enviado, error, descartado; reintentos; clave de idempotencia).
  - `dias_reposicion` en `categoria` y en `producto`.
  - Una tarea cada hora, de 10 a 18, arma lo que toca y le avisa a la función.
- **`mails-novedades`** (función): manda lo pendiente. La llama la base con su propia clave del
  Vault, como `mails-pedidos`. Antes de mandar vuelve a mirar que el envío siga prendido y que la
  persona no se haya dado de baja.
- **`baja-novedades`** (función pública): recibe la baja de un clic (Gmail) y la del botón de la
  página de baja. Una visita sola no da de baja (los antivirus abren los enlaces); hace falta el
  botón o el pedido de baja del programa de correo.
- **La página de baja** va con la app web (`/baja.html`): pide confirmar y llama a la función.
  Queda publicada con la próxima versión.
- **Pantallas:** en la ficha del producto, «Se repone cada (días)»; en Configuración, «Mails de
  novedades»: prender o apagar, enlace de reseñas, enlace de la tienda y días por categoría.
- **Remitente:** `correo.remitente_novedades` si está cargado; si no, el de siempre. Se carga cuando
  esté dado de alta el subdominio de novedades.

## Lo que queda para después

- Los productos con foto y botón a la tienda: falta el formato del enlace de cada producto.
- Bienvenida, carrito abandonado, mails de cuenta: dependen de la tienda (`docs/mails-tienda.md`).
- `POST /contactos/baja` y `GET /contactos/{email}` en la API de la tienda.
- Quien tiene una compra programada en la tienda también recibe el recordatorio: el sistema no sabe
  de las compras programadas hasta que la tienda las avise.
