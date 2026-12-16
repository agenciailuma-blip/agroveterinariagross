---
tags: [spec, facturacion]
estado: propuesta, la presenta el usuario al cliente; se hace sólo con su OK
---

# Factura y proforma manual

> **Estado (16/12):** el usuario se la presenta a Gross con las recomendaciones de abajo. Las cinco
> decisiones están en [`Preguntas al cliente`](../40%20·%20Cliente/Preguntas%20al%20cliente.md).
> No se programa nada hasta que el usuario dé el OK con las respuestas.

Pedido del usuario (16/12): una pantalla para armar una factura o una proforma a mano, sin entrar
a ARCA y sin pasar por el mostrador. Cada renglón se escribe a mano o se elige del catálogo.

**Tamaño: grande.** Toca facturación ARCA y la base (una función nueva).

## Qué ve Gross

Menú **Facturación → Factura manual** (al lado de Notas de crédito y de débito).

1. Arriba, **Factura** o **Proforma**.
2. **Cliente**: se busca en la lista, como en las notas a mano. La letra (A o B) sale de su
   condición de IVA, como siempre.
3. **Renglones**: cada uno con descripción, cantidad, precio unitario con IVA y alícuota (21 %,
   10,5 %, 27 %, 0 %, exento). En cada renglón se puede **elegir un producto del catálogo**: completa
   descripción, precio de la lista del cliente y alícuota, y se puede cambiar todo.
4. Abajo, neto, IVA y total, iguales al centavo a lo que después dice el comprobante.
5. **Emitir**: la factura pide el CAE y se imprime como cualquier factura. La proforma sale con su
   número PRO y se imprime como las de hoy.

Las facturas manuales aparecen en Facturación → Emitidas como las demás (y en el Libro IVA y los
TXT del contador). Las proformas, en No fiscales. Si ARCA no contesta, la factura queda en la cola
de Facturación para reintentar, igual que una nota.

## Cómo (para el que programa)

- **Factura:** función nueva `emitir_factura_manual` copiada de `emitir_nota_manual`
  (`20261123120000`): renglones en `comprobante_linea`, sin venta, id puesto por la pantalla para
  no sacar dos números, permiso `facturacion.emitir`, auditoría. Después `solicitarCae` como hoy.
  Ver que `arca-wsfe-solicitar-cae`, el imprimible, el Libro IVA y el TXT lean bien un comprobante
  de familia factura sin venta (con las notas a mano ya leen `comprobante_linea`).
- **Proforma:** `comprobante_no_fiscal` tipo `comprobante_interno` con sus renglones
  (`producto_id` ya es opcional), sin venta.
- Pantalla nueva `pages/FacturaManual.tsx`, reutilizando el renglón de `NuevaNotaManual` y el
  buscador de productos.
- Pruebas: totales al centavo, qué falta para emitir, prueba SQL en `supabase/pruebas/` que deshace
  lo que hace. Pantalla a 375 px en `app/pruebas/vista/`.

## Decisiones (se preguntan al usuario)

1. **La plata.** Recomendado: va a la **cuenta corriente** del cliente si la tiene; si no, queda
   como factura sin cobrar y se cobra con un recibo libre (ya existe). Alternativa: cobrarla en la
   caja en el momento.
2. **El stock.** Recomendado: **no mueve stock**, aunque el renglón sea del catálogo; el producto
   sólo completa datos. La mercadería se mueve con remito o con el mostrador.
3. **Percepción de IIBB.** Recomendado: **se calcula igual que en la caja** cuando el cliente es
   Responsable Inscripto y no está excluido (las notas a mano no la llevan).
4. **Quién puede.** Recomendado: los mismos que hoy emiten notas a mano (`facturacion.emitir`).
5. **Proforma → factura.** Recomendado: botón **«Facturar esta proforma»** en la proforma manual,
   que abre la factura con los mismos renglones.
