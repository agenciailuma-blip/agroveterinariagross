---
tags: [spec, reportes, ventas]
estado: aplicada en producción (21/12), app 0.36.1 sin publicar
pedido: 2026-12-21
---

# El costo en cada venta

Hoy el margen de los reportes se calcula con el costo **de hoy** de cada producto. Con precios que
suben, una venta de noviembre aparece con menos margen del que tuvo. La idea: que cada renglón de
venta guarde el costo que tenía el producto en el momento de vender.

## Lo que se encontró (21/12)

- **Sólo 199 de 2.343 productos tienen costo cargado**: el 9 % de lo vendido. El margen hoy sale
  de muy pocos productos, guarde o no el costo cada venta.
- No hay compras cargadas en el sistema (el historial de costos de compras está vacío).
- **No se perdió nada todavía:** el registro de cambios guarda los 231 cambios de costo hechos desde
  el 25/11 (185 productos), con fecha. Con eso se reconstruye el costo de cada venta pasada.

## Cómo se haría

1. **En la base, sin tocar las PC del mostrador.** Una columna `costo` en cada renglón de venta, que
   la base completa sola al recibir el renglón, con el costo del producto en ese momento. No cambia
   la caja ni hace falta publicar versión. Una venta hecha sin internet toma el costo del momento en
   que sube (en general, minutos después).
2. **Las ventas pasadas, desde el 25/11:** se completan con el costo que tenía cada producto el día
   de la venta, sacado del registro de cambios. Para eso, durante la migración se apaga un instante
   el candado que impide tocar ventas cobradas (sólo se escribe esa columna nueva; importes, totales
   y facturas no se tocan).
3. **Los reportes** (margen de Mercadería y de Equipo) pasan a usar el costo guardado. Renglones sin
   costo siguen apareciendo como «sin costo», igual que hoy.

## Lo que no cubre

- Los productos sin costo: hay que cargarlos (a mano, o importando una lista de precios de
  proveedor). Es lo que de verdad destraba el margen.
