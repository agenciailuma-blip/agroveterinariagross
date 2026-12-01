---
tags: [spec]
fecha: 2026-12-01
estado: programado (0.28.3), falta publicar
---

# DNI del comprador desde $10.000.000

ARCA rechaza una factura B de $10.000.000 o más sin comprador identificado (error 10015). Hoy la
venta se cobra igual y la factura queda rechazada (MOS2-000169, 30/11). No hubo ninguna venta real
cerca de ese importe: la mayor fue de $1.883.624.

## Propuesta (opción A)

- Se aplica sólo a la **factura** a un comprador sin documento (tipo 99 o sin número), con total
  (más percepción) desde $10.000.000. La factura A ya exige CUIT. La proforma no cambia.
- **Mostrador**, antes de *Cobrar* y *Enviar a caja*: «Para facturar desde $10.000.000 hace falta el
  DNI o CUIT del comprador», con *Elegir el comprador* (abre el buscador de clientes) y *Seguir sin
  factura*.
- **Cobro** (caja o mostrador): con *Factura* elegida no deja cobrar y dice lo mismo. Si el cliente
  de la venta existe y le falta el documento, se carga en Clientes y se cobra; si es Consumidor
  Final, se rehace la venta en el mostrador con el comprador. Funciona sin conexión.
- El importe queda fijo en el programa; si ARCA lo cambia, va en una versión.
- Sin cambios en la base. Toca la lectura de la venta en `lib/api/caja.ts` y `lib/local/caja.ts`
  para traer el documento (zona delicada).
- Al programar (revisores): cuentan **tipo y número** (el tipo 99 no vale aunque haya número); a
  Consumidor Final no se le pide cargar la ficha; sin medio de pago elegido, el mostrador mira el
  mayor entre contado y tarjeta.

## Descartado por ahora (opción B)

Escribir el DNI en la misma pantalla de cobro y cambiar ahí el comprador de la venta: más cómodo,
pero cambia la base y el cobro sin conexión.

## Fuera de esto

Facturas juntadas desde *Por facturar* y notas hechas a mano.
