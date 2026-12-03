---
tags: [spec, facturacion]
fecha: 2026-12-03
estado: aplicado en la base y publicado (0.28.8) el 03/12
---

# Al monotributista se le emite Factura A

## Qué pasó

El 03/12 ARCA rechazó dos veces la factura de un pedido mayorista a un monotributista:
«10243: El campo Condicion IVA receptor no es valido para la clase de comprobante informado».

La tabla `condicion_iva_receptor` decía que a las tres condiciones de monotributo (6 Responsable
Monotributo, 13 Monotributista Social, 16 Monotributo Trabajador Independiente Promovido) se les
emite **B**. Gross es Responsable Inscripto, y ARCA sólo les acepta **A** (es lo que devuelve
`FEParamGetCondicionIvaReceptor`). Hasta el 03/12 nunca se le había facturado a un monotributista,
por eso no apareció antes. Las 61 Facturas A a inscriptos y las B a consumidor final salieron bien.

## Qué se cambia

1. **La tabla** (migración `20261203120000`): 6, 13 y 16 pasan a A. La letra se decide sólo ahí,
   en la base (`tipo_comprobante_para`) y en las cajas sin conexión (bajan la tabla entera).
2. **La Factura A pide CUIT:** el control que ya tenía el Responsable Inscripto vale también para
   el monotributo. Los 63 monotributistas activos tienen CUIT. La ficha del cliente avisa si falta.
3. **Las facturas sin CAE con la letra vieja** (pendientes o rechazadas, ninguna llegó a ARCA)
   pasan a Factura A con un número libre. Al reintentarlas desde Facturación, la alineación con
   ARCA les da el número definitivo. Hoy son dos: las de los pedidos mayoristas 19 y 20.
4. **Leyenda de la Ley 27.618** en la Factura A a un monotributista (ticket, hoja A4 y sus vistas
   en pantalla), como pide ARCA.

## Lo que queda para decidir

Los pedidos mayoristas 19 y 20 son del mismo cliente, por el mismo total ($ 605.156,82) y con
diez minutos de diferencia: parece el mismo pedido cargado dos veces después del primer rechazo.
Las dos ventas quedaron cobradas. Si es un duplicado, se anula una (desde la venta, como cualquier
otra) y se reintenta la otra desde Facturación.

## Cómo se prueba

- `supabase/pruebas/monotributo-recibe-factura-a.sql`, en el mismo envío que la migración: revisa
  la tabla, la letra que da la base, el control de CUIT, que no quede ninguna factura sin CAE con
  la letra vieja y que no haya números repetidos. Termina con error y deshace todo.
- Pruebas de la app: la leyenda sale en la A a monotributista y no en la A a inscripto ni en la B.
