---
estado: aprobada el 01/12 (titular, CUIT y alias, sin CBU; sigue Resend); programada, espera OK para aplicar
tamaño: grande (API de la tienda, base, mails, datos personales)
---

# Segunda etapa de los mails: lo que pide la tienda

La tienda leyó [`mails-tienda.md`](../mails-tienda.md) y ya tiene su parte hecha en homologación,
apagada hasta que nuestras rutas respondan (respuesta del 01/12). Con esto prendido, la tienda deja
de mandar los mails de pedidos, carrito y producto visto. Sigue a la primera etapa
([novedades](2026-11-30%20Mails%20de%20novedades%20-%20reposici%C3%B3n%20y%20rese%C3%B1a.md)).

## Lo que la tienda ya hace

- Pide por `POST /mails`: verificación, contraseña, arrepentimiento, compra programada.
- Avisa por `/eventos` las cuentas nuevas, los cambios de carrito y los productos vistos, y por
  `/contactos` las bajas. Si no respondemos, reintenta.
- Consulta `GET /contactos/{email}` antes de mostrar la preferencia de novedades.
- **El enlace de cada producto:** `https://homologacion.agroveterinariagross.com.ar/producto/erp-{id}`
  (el `id` del sistema). En producción cambia el dominio.

## Respuestas a los 9 puntos (propuestas)

| # | La tienda pregunta | Propuesta |
|---|---|---|
| 1 | Mandar el CBU en cada `POST /pedidos` | **No en el pedido.** Una clave filtrada permitiría mandar mails con la marca del local y un CBU falso: es la estafa típica. Al revés: Gross lo carga **en el sistema** y la tienda lo lee de `GET /transferencia` para mostrarlo en el checkout. Un solo lugar, y el mail sale con el mismo dato que vio el comprador |
| 2 | Si `/mails` no responde, mandan ellos contraseña y arrepentimiento | **Sí**, con dos condiciones: que cada pedido traiga un `id` propio (si llega dos veces, sale una), y que manden el suyo sólo después de reintentar un par de minutos y sólo si no hubo respuesta o fue un error 5xx. Un 4xx no se reintenta |
| 3 | No guardar los enlaces completos en los registros | **Sí.** El enlace no se escribe en ningún registro y se borra de la base apenas sale el mail (o a la hora, si no salió) |
| 4 | La vuelta de la baja | **Sí:** `POST /contactos/alta { "email" }`. Sólo la manda la tienda, cuando la persona tilda la casilla en su cuenta |
| 5 | Carrito y producto visto sólo de quien acepta novedades | **Sí**, así tiene que ser |
| 6 | Compra sin cuenta con «recibir novedades» tildado | **`POST /contactos/alta`**, no `cuenta-nueva`: acaba de comprar, y la bienvenida con cupón de primera compra no le corresponde |
| 7 | Pagos de Mercado Pago no aprobados | **Dejarlo así.** Si el carrito sigue con productos, le llega el recordatorio de carrito, que es lo que sirve |
| 8 | Los cambios de estado del arrepentimiento | **Los manda el sistema** (todo mail lo manda el sistema): un tipo más en `/mails`, `arrepentimiento_estado`, con `datos.estado`. Que la tienda pase la lista de estados y qué dice cada uno |
| 9 | Aceptar el dominio de homologación en los enlaces | **Sí.** Los dominios permitidos quedan en Configuración: hoy homologación; producción, cuando lo pasen |

## Qué se construye

**En la API de la tienda** (misma clave, misma puerta, cada ruta es una función de la base):

| Ruta | Qué hace |
|---|---|
| `POST /mails` | Anota el mail de cuenta y responde `202 { id }`. Tipos: `verificacion`, `contrasena`, `arrepentimiento`, `arrepentimiento_estado`, `compra_programada`. Idempotente por el `id` de la tienda. Enlace sólo de los dominios permitidos (`400 enlace_invalido`) |
| `POST /eventos/cuenta-nueva` | Alta del contacto y la bienvenida (con el cupón si viene) |
| `POST /eventos/carrito` | Guarda el carrito entero; vacío, cancela los recordatorios |
| `POST /eventos/producto-visto` | Anota la visita |
| `POST /contactos/baja` · `POST /contactos/alta` | Baja o vuelta de las novedades (`baja_por = 'tienda'`) |
| `GET /contactos/{email}` | `{ "acepta_novedades": true }`. Si no está, `true` |
| `GET /transferencia` | `{ titular, cuit, alias }`, de Configuración (sin CBU por ahora) |

**Los mails nuevos:**

- **De cuenta** (salen aunque las novedades estén apagadas; no llevan baja): verificá tu correo,
  restablecé tu contraseña, recibimos tu arrepentimiento, cambio de estado del arrepentimiento, tu
  compra programada está lista. Salen enseguida, con reintentos.
- **De novedades** (con el interruptor y la baja de la primera etapa):
  - **Bienvenida:** al toque, con el cupón si vino. **Segunda** a los 3 días si no compró, con
    productos destacados (los más vendidos del mes que se venden online y se pueden promocionar).
  - **Carrito abandonado:** a las 3 horas sin cambios y al otro día, con foto, nombre y botón a cada
    producto. Lo cancela un carrito vacío o un pedido del mismo mail.
  - **¿Seguís interesado?** (producto visto): como mucho uno por semana por persona, si no lo compró.
- **«Recibimos tu pedido»** con los datos para transferir cuando el pedido viene con
  `medio_pago = transferencia`.
- Los mails de novedades suman los productos con foto y botón (`tienda.url_imagenes` + el enlace
  `/producto/erp-{id}`), sin productos con receta ni fitosanitarios.

**Topes y cuidados:**
- Los mails de cuenta: hasta 5 por dirección y por tipo por día. Así una clave filtrada no sirve
  para llenarle la casilla a alguien con la marca del local.
- Los de novedades: el tope de 3 días entre flujos distintos (los dos de un mismo carrito o de la
  bienvenida no se frenan entre sí) y el tope diario de la primera etapa.
- **El tope diario (40 novedades por día) puede quedar corto** con los carritos. Decidido el 01/12:
  seguimos con el servicio de correo actual y se revisa si hace falta otro cuando haya volumen.

## Lo que hace falta de Gross

- **Los datos para transferir** (titular, CUIT y alias) en Configuración → Facturación.
- El enlace de reseñas y los días de reposición (siguen pendientes de la primera etapa).

## Revisión (01/12)

Los revisores de código y seguridad pidieron, y quedó hecho: UUID estricto en los carritos (uno mal
armado trababa el planificador), el segundo recordatorio a ~20 horas del primero ya enviado, un
carrito por dirección por vuelta, tope de bienvenidas (20 por hora y el cupo diario) y una sola por
dirección, topes de mails de cuenta (8 por dirección y 300 por día, con candado), texto libre
restringido (código, pedido, fecha, estado y nombre), el arrepentimiento sólo de una compra de esa
dirección, el sí obligatorio y registrado (`alta_en`, `alta_por`), un alta de la tienda que no pisa
una baja hecha desde el mail o el local, carrito y visitas sólo de quien dijo que sí, el cupón sólo
si coincide con el cargado, retención (mails de cuenta 90 días, novedades 400) y el alias y el CUIT
revisados también en la base. Configuración ya queda en la auditoría.

El seguimiento de clics del servicio de correo está apagado (revisado el 01/12). Pendiente fuera del
código: cambiar `tienda.dominio` al de producción
cuando la tienda pase, y la inscripción de la base en el registro de la AAIP.

## Lo que no cambia

Los mails del pedido, la factura y las novedades de la primera etapa siguen igual. La tienda sigue
creando y validando sus cupones.

## Borrador de respuesta a la tienda

> ¡Gracias! Va la respuesta a cada punto:
>
> 1. Preferimos no recibir los datos bancarios en el pedido: si la clave se filtra, alguien podría
>    hacer salir mails con la marca del local y otra cuenta. Los cargamos en el sistema y ustedes
>    los leen de `GET /transferencia` (titular, CUIT y alias) para mostrarlos en el checkout. Así hay
>    un solo lugar y el mail dice lo mismo que vio el comprador.
> 2. De acuerdo. Mándennos en cada `POST /mails` un `id` propio: si llega dos veces, sale un solo
>    mail. Manden el suyo sólo si después de reintentar un par de minutos no hubo respuesta o fue un
>    error 5xx; un 4xx no se reintenta.
> 3. Sí: el enlace no queda en ningún registro y se borra apenas sale el mail.
> 4. Sí: sumamos `POST /contactos/alta { "email" }`.
> 5. Sí, perfecto.
> 6. Mándenlo como `POST /contactos/alta`. La bienvenida trae el cupón de primera compra, y quien
>    acaba de comprar no lo necesita.
> 7. Déjenlo así: si el carrito sigue con productos, le llega el recordatorio de carrito.
> 8. Los mandamos nosotros, con un tipo más en `/mails`: `arrepentimiento_estado`, con
>    `datos.estado`. ¿Nos pasan la lista de estados y qué tiene que decir cada uno?
> 9. Listo, aceptamos el dominio de homologación. Pásennos el de producción cuando lo tengan.
>
> Algunas reglas que van a ver en la documentación:
> - En `cuenta-nueva`, `acepta_novedades` es obligatorio (`true` o `false`).
> - El cupón de la bienvenida tiene que ser el que cargamos en el sistema; pásennos el código que
>   crearon.
> - En los arrepentimientos, `datos.pedido` es obligatorio y tiene que ser una compra de ese mismo
>   mail. `datos.fecha` va como `AAAA-MM-DD`.
> - Quien se dio de baja desde el mail sigue de baja aunque llegue un `/contactos/alta`: la
>   respuesta trae `acepta_novedades: false`.
> - Que los enlaces de verificación y contraseña venzan en pocos minutos y sirvan una sola vez, y
>   que el dominio no tenga redirecciones abiertas.
>
> Les avisamos cuando las rutas respondan en homologación para probar un mail de cada tipo.
