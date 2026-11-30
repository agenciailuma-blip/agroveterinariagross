---
para: el equipo de la tienda online
tipo: propuesta de integración
---

# Los mails al comprador: qué manda el sistema y qué le pasa la tienda

> **Criterio de redacción:** documento para un tercero, atemporal. Sin estado del proyecto ni
> nombres de proveedores. Cuando se acuerde, lo que define endpoints pasa a `api-tienda.md`.

## La regla

**Todos los mails al comprador los envía el sistema de gestión**, desde la dirección del local y
con su diseño. La tienda no envía mails: le avisa al sistema lo que pasa de su lado y el sistema
decide qué mail sale, cuándo y a quién. WhatsApp y las notificaciones push siguen siendo de la
tienda.

Todas las llamadas usan la misma clave y la misma dirección base que la API de pedidos
(`Authorization: Bearer $CLAVE_GROSS`, `.../functions/v1/api-tienda/`).

## Lo que la tienda apaga, y quién lo reemplaza

| Mail que hoy envía la tienda | Desde ahora |
|---|---|
| Pago pendiente, pago aprobado, pendiente de revisión, pedido confirmado | «Recibimos tu pedido», al registrarse el pedido. Si se paga por transferencia, trae los datos para transferir |
| Pedido entregado | «Listo para retirar» (si retira) y «Salió» (si es con envío), cuando el local lo marca |
| Pedido cancelado | «Se canceló», con lo que se devuelve si se pagó en la web |
| — | La factura, con el PDF adjunto |
| Verificación de correo, recuperación de contraseña | El sistema, a pedido de la tienda (ver «Mails de cuenta») |
| Arrepentimiento recibido | El sistema, a pedido de la tienda |
| Carrito abandonado, producto visitado | El sistema, con los eventos que manda la tienda |
| Beneficio de bienvenida | El sistema, con el evento de cuenta nueva |
| Recordatorio de compra programada (por mail) | El sistema, a pedido de la tienda. WhatsApp y push siguen en la tienda |
| Campañas (ofertas, recomendados, últimas unidades) | A definir (ver al final) |

Los mails del pedido ya salen solos con lo que la tienda manda hoy en `POST /pedidos`: no hace falta
nada nuevo para ellos.

## Mails de cuenta: `POST /mails`

Los mails que dependen de un enlace que genera la tienda (verificar el correo, cambiar la
contraseña) o de un trámite propio de la tienda. La tienda arma el enlace; el sistema arma y manda
el mail.

```json
{
  "tipo": "verificacion",
  "email": "maria@ejemplo.com",
  "nombre": "María",
  "enlace": "https://tienda.ejemplo/verificar?token=…",
  "datos": {}
}
```

| `tipo` | Qué manda | `enlace` | `datos` |
|---|---|---|---|
| `verificacion` | Confirmá tu correo | El de verificación | — |
| `contrasena` | Restablecé tu contraseña | El de cambio | — |
| `arrepentimiento` | Recibimos tu pedido de arrepentimiento | Opcional | `codigo` (ej. `ARR-YNHFSYSU`), `pedido` |
| `compra_programada` | Tu compra programada está lista | El del checkout | `fecha`, `productos` (`id`, `cantidad`) |

- **El enlace tiene que ser del dominio de la tienda**; uno de otro dominio se rechaza (`400
  enlace_invalido`). Así una clave filtrada no sirve para mandar enlaces a cualquier sitio.
- Responde `202` con un `id`. El envío es inmediato y se reintenta solo si falla.
- `nombre` es opcional y se usa en el saludo sólo en estos mails, que van a la cuenta que lo pidió.

## Eventos de marketing

### `POST /eventos/cuenta-nueva`

Una cuenta nueva o una suscripción a novedades. Dispara la bienvenida (y su segundo mail a los 3
días si no compró).

```json
{ "email": "maria@ejemplo.com", "origen": "registro", "acepta_novedades": true, "cupon": "ENVIOGRATIS" }
```

- `origen`: `registro` o `suscripcion`.
- `cupon`: el código del beneficio de bienvenida que la tienda le asignó, si hay. El cupón lo crea
  y lo controla la tienda (usos, mínimo, exclusividad); el sistema sólo lo muestra.

### `POST /eventos/carrito`

Cada vez que cambia un carrito de alguien con mail conocido. Se manda el carrito entero, no el
cambio.

```json
{ "carrito": "c-8f2a", "email": "maria@ejemplo.com", "productos": [{ "id": "…", "cantidad": 2 }], "enlace": "https://tienda.ejemplo/carrito?c=c-8f2a" }
```

- El sistema manda el primer recordatorio a las 3 horas sin cambios y el segundo al otro día.
- Un carrito vacío (`productos: []`) o un pedido que entra con el mismo mail cancela los
  recordatorios.

### `POST /eventos/producto-visto` (opcional)

```json
{ "email": "maria@ejemplo.com", "producto": "…" }
```

Lo usa el sistema para «¿Seguís interesado?», como mucho uno por semana por persona.

## Novedades y baja

- Cada mail de promoción lleva un enlace para darse de baja, que atiende el sistema. La baja no
  frena los mails del pedido, de la factura ni de la cuenta.
- **`POST /contactos/baja`** `{ "email": "…" }`: cuando el comprador destilda «recibir novedades»
  en su cuenta de la tienda.
- **`GET /contactos/{email}`** `→ { "acepta_novedades": true }`: para mostrar la casilla como
  corresponde (la baja pudo hacerse desde un mail).

## Cupones

Los cupones los crea y los valida la tienda, como hoy. El sistema usa, para cada campaña que lleve
cupón (bienvenida, reactivación), el código que el local carga en su configuración, o el que llegue
en el evento. **La tienda tiene que tener creado ese cupón** con sus reglas; si el comprador lo usa,
el pedido llega a `POST /pedidos` con el precio ya descontado, como cualquier cupón.

## Los productos en los mails

Para mostrar productos con foto y botón, el sistema necesita armar el enlace de cada producto en la
tienda a partir de su `id`. **A definir con la tienda:** el formato del enlace (por ejemplo
`/producto/{id}`), o que la tienda lo devuelva junto con el producto.

## Lo que falta definir

1. **Campañas manuales** (oferta de la semana, recomendados, últimas unidades): si se arman desde
   el sistema o se dejan sólo por push y WhatsApp desde la tienda.
2. **El enlace de cada producto** (ver arriba).
3. **Los datos para transferir** que van en «Recibimos tu pedido»: el local los carga en su
   configuración.
