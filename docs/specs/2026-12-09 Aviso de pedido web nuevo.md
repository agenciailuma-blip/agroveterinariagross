---
estado: OK del usuario (09/12); cartel por PC decidido el 09/12
tamaño: grande (base de datos, mails)
pedido: Lucas, 09/12
---

# Aviso de pedido web nuevo

**Pedido de Lucas (09/12):** que a José, encargado de las ventas online, le llegue un mail cuando
entra un pedido de la tienda, y que el sistema se lo muestre claro: una campanita arriba a la
derecha y un cartel que aparezca en pantalla al entrar el pedido, para que no se le pase.

## Lo que hay hoy

- El único aviso es el numerito de *Ventas* y de la pestaña *Pedidos web*. Se actualiza cada
  minuto y **suma dos cosas distintas**: pedidos por preparar o entregar y devoluciones pendientes
  de pedidos cancelados. El 09/12 marcaba 7: 2 pedidos (uno de prueba) y 5 devoluciones (4 de
  pruebas de homologación y la de tobias tarnowski). Por eso el número no dice nada.
- José Quipildor tiene usuario (rol Vendedor, que ve los pedidos web) **sin mail cargado**.
- El rol Vendedor lo usan también las PC del mostrador (Caja 1, Mostrador 1 y 2): todo lo que se
  le dé a «quien ve los pedidos web» les aparecería en medio de una venta.

## Qué se hace

José vende con PIN en las PC compartidas (Mostrador 1, Mostrador 2, Caja 1) y no inicia sesión:
un cartel «por usuario» nunca le aparecería. Decidido con el usuario (09/12): **el cartel es de la
PC; el mail, de la persona.**

1. **El mail:** en la ficha de la persona, la casilla *Avisarle por mail los pedidos web* con su
   *Mail para los avisos* (aparte del correo de la sesión, que José no tiene). Al entrar un pedido,
   a cada persona marcada le llega «Pedido web nuevo GR-… · $ total»: cliente, contacto, entrega,
   productos y si ya está pagado. Sin enlaces. Sale por la misma cola que los mails al comprador
   (con su reintento); los pedidos con dirección de prueba no avisan.
2. **La campanita** arriba a la derecha, para quien ve Pedidos web: cuántos pedidos esperan que
   alguien los empiece a preparar (estado «recibido») y la lista corta, con un toque a cada uno.
3. **El cartel con sonido:** desde la campanita, *Avisar en esta PC con cartel y sonido*. En esa
   PC, cuando entra un pedido (a más tardar un minuto después) aparece en el centro «Entró un
   pedido web», con *Ver pedido* y *Después*. Lo visto se recuerda en la PC; un pedido de más de un
   día o ya preparado no salta.
4. **El numerito** cuenta sólo pedidos por preparar o entregar; las devoluciones siguen a la vista
   en *Pedidos web*.

## Cómo (para la fábrica)

- Base ([`20261209120000`](../../supabase/migrations/20261209120000_aviso_de_pedido_web_nuevo.sql)):
  tabla `aviso_pedido_web` (persona → mail, la gestiona `usuarios.gestionar`); tipo `nuevo` en
  `pedido_tienda_mail`, que pasa de uno por tipo y pedido a uno por tipo, pedido y dirección; el
  disparador del comprador cambia sólo su `on conflict`; disparador nuevo
  `pedido_tienda_avisa_al_local`; `pedidos_web_pendientes()` sin las devoluciones.
- `mails-pedidos` arma el «nuevo» con `armarMailPedidoNuevo` (`enviar-factura/reglas.ts`).
- App: `components/AvisoPedidosWeb.tsx` y `lib/avisoPedidosWeb.ts` (usa la misma consulta de
  Pedidos web cada minuto); `Usuarios.tsx` la casilla; `PedidosWeb.tsx` abre `?pedido=…`.
- Vista con datos inventados: `app/pruebas/vista/pedidos-web.html`.

## Fuera de esto

- Avisos del celular o de WhatsApp.
- Avisos de mayorista o de cobros (se pueden sumar después a la misma campanita).
