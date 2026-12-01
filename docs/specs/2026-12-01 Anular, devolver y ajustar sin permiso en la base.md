---
tags: [spec]
fecha: 2026-12-01
estado: programado (0.28.5); falta aplicar la base y publicar
---

# Anular, devolver y ajustar: el permiso sólo está en la pantalla

Lo vio el revisor de seguridad al preparar *Descartar venta*. No es nuevo: viene de antes.

## Qué pasa hoy

Cuatro funciones de la base **no revisan ningún permiso** y las puede llamar cualquier usuario con
sesión (con la consola del navegador, no con la pantalla):

| Función | Qué hace | Permiso que sólo mira la pantalla |
|---|---|---|
| `anular_venta` | Anula una venta, también una ya cobrada: devuelve el stock y le acredita al cliente | Anular ventas |
| `anular_venta_con_nota_credito` | Lo mismo, y emite la nota de crédito si había factura | Emitir facturas |
| `devolver_lineas_de_venta` | Devolución por partes, con su nota de crédito | Emitir facturas |
| `ajustar_total_venta` | Cambia el total de una venta | Ajustar el total |

Las reglas de la base le dejan al Cajero (cobra, tiene «Emitir facturas» y no «Anular ventas»)
modificar ventas, mover stock y cargar cuenta corriente: alcanza para anular una venta cobrada
sin el permiso. No hay constancia de que haya pasado. Con la auditoría de la base se puede mirar.

## Lo que ya está bien cerrado

`descartar_venta_en_caja` (nueva), `pedido_web_cancelar`, `venta_a_proforma_a_convenir`,
`editar_venta_en_caja` y `marcar_documentacion_venta` piden su permiso en la base.

## Propuesta

1. **Quién puede anular o devolver.** El permiso *Anular ventas y registrar devoluciones* (hoy
   Administrador y Vendedor). Si la venta tiene factura, además *Emitir facturas*, como ya pide
   cancelar un pedido web. **Esto cambia lo que ve el Cajero:** hoy la pantalla le ofrece *Devolver*
   en una factura y desaparecería, salvo que Lucas le dé el permiso desde *Roles*.
2. `ajustar_total_venta` pide *Ajustar el total de la venta* en la base.
3. `anular_venta` deja de poder llamarse desde afuera. Sólo la usan las funciones de arriba, que
   pasan a revisar el permiso por su cuenta (`anular_venta_con_nota_credito` y
   `devolver_lineas_de_venta` pasan a ejecutarse con permisos de la base, como las demás).
4. La pantalla esconde *Devolver* a quien no tiene el permiso, para que no vea un botón que falla.
5. Una prueba que, con un usuario sin permiso, llame a cada una y falle.

## Riesgos

Grande: base, caja y notas de crédito (zona delicada). Hay que probar cada camino con cada rol:
devolver una factura entera, por partes, cancelar un pedido web, «a convenir» y descartar. Un
error acá deja sin poder devolver a quien sí debe poder, en pleno mostrador.

## A decidir

¿Puede el Cajero devolver una factura? Recomendación: **no**, que sea de quien tiene *Anular ventas*,
que es lo que dice el nombre del permiso. Si Gross quiere que sí, se le da el permiso a ese rol.
