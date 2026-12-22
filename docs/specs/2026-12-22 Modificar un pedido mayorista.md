---
tags: [spec, mayorista]
estado: programada (22/12, app 0.38.0), migración aplicada, publicada (22/12)
pedido: 2026-12-22
---

# Modificar un pedido mayorista en curso

Pedido del vendedor de calle, que Lucas pasó el 22/12: poder agregar o sacar productos y cambiar
cantidades de un pedido ya mandado, **antes de que Lucas lo corrobore**, sin cancelarlo y armar otro.

## Cómo es hoy

- El vendedor, con el pedido «Para corroborar», sólo puede cancelarlo.
- El local puede corregir cantidades o sacar un producto (cantidad en cero), pero no agregar.
- La base no tiene ninguna función que permita al vendedor cambiar un pedido que ya llegó.

## Qué se haría

1. **Botón «Modificar el pedido»** en la ficha, sólo en «Para corroborar». Abre la misma pantalla con
   la que se arma, ya cargada: productos, cantidades y la nota para el local. El cliente no se cambia.
   El pedido conserva su número. Se guarda con «Guardar los cambios».
2. **Quién:** el vendedor, los suyos; quien atiende los pedidos en el local, todos. Son los mismos que
   hoy pueden cancelarlo en ese estado. Una vez corroborado, el vendedor ya no lo toca.
3. **Precios:** lo que ya estaba conserva el precio con el que se pidió, aunque cambie la cantidad; lo
   que se agrega va al precio de hoy de la lista del cliente. Cambiar un precio a mano sigue pidiendo
   su permiso, y sólo en un pedido propio: al facturar, el precio cambiado queda anotado a nombre del
   vendedor del pedido.
4. **Que no se crucen:** si Lucas lo corrobora mientras el vendedor lo modifica, los cambios no entran
   y la pantalla lo dice. Si el vendedor lo modifica mientras Lucas lo tiene abierto, al corroborar se
   le avisa que cambió, para que lo mire de nuevo.
5. **A la vista:** la ficha dice «Modificado el … por …».
6. **Mail al cliente:** no sale solo al modificar. Si ya se le había mandado el detalle, la pantalla
   ofrece mandarle el actualizado.
7. **Con señal:** modificar necesita conexión. Sin señal los cambios no se guardan y la pantalla lo
   dice, sin perder lo que se estaba editando.

8. **Deuda vencida:** si un encargado ya lo había autorizado y el total sube, se pide de nuevo.

## La base (zona delicada)

Una migración nueva en `supabase/migrations/`:

- `pedido_mayorista`: columnas `modificado_en` y `modificado_por`, vacías en los pedidos que ya están.
- `mayorista_modificar_pedido`: traba el pedido, mira permiso, dueño y estado, y reemplaza los renglones
  todos juntos o ninguno.
- `mayorista_confirmar_pedido`: suma un dato opcional, la última modificación que vio quien corrobora.
  Las PC con la versión anterior siguen andando igual.
- `mayorista_pedidos`: devuelve los dos datos nuevos.

No cambia ningún pedido existente, ni ventas, stock, cuentas corrientes o facturación.

## Orden

Programar y probar; revisores de código, seguridad, uso y diseño; aplicar la migración con OK; publicar
la versión nueva desde la PC.
