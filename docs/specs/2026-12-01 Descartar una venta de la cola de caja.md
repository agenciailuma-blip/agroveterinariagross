---
tags: [spec]
fecha: 2026-12-01
estado: programado (0.28.4); falta aplicar la base y publicar
---

# Descartar una venta de la cola de caja

Una venta enviada a caja que no se va a cobrar (se rehízo, el cliente no volvió) queda esperando
para siempre: no hay botón para sacarla (`anular()` en `lib/api/caja.ts` no lo usa nadie). Se puede
cobrar por error, o cobrar dos veces si se rehizo.

El 01/12 había 33 en la cola: 26 del local (desde el 25/11, $1.009.395) y 7 pedidos web. Ninguna
con stock movido, papeles, factura ni pagos cargados.

## Propuesta

- En la **Caja**, con la venta abierta: *Descartar venta*, apartado del botón *Cobrar*.
- Pide el **motivo** (lista corta: *Se rehízo*, *El cliente no la llevó*, *Cargada por error*, u
  otro) y confirma mostrando código, cliente e importe. Ni Enter ni F10 la aceptan.
- **Quién:** el permiso *Anular ventas y registrar devoluciones* (hoy Administrador y Vendedor; no
  Cajero). Se cambia desde *Usuarios → Roles*.
- La venta queda **anulada**, no borrada, con motivo, fecha, la cuenta y el nombre de quien atendía.
  Si tenía un remito, su mercadería vuelve al stock (lo mismo que hoy al anular).
- **Pedidos web:** no se descartan desde la caja; se cancelan en *Pedidos web*, que avisa al
  comprador.
- **Sólo con conexión.**

## Cómo

Función nueva en la base, `descartar_venta_en_caja`: bloquea la venta, exige el permiso y que siga
`en_caja` (si otra PC la cobró un momento antes, no la toca), rechaza las de la web y usa
`anular_venta`. No alcanza con llamar a `anular_venta` desde la pantalla: esa también anula una venta
ya cobrada y no verifica el permiso. Grande: base y caja. Versión nueva.

## Riesgo que queda

Si una PC **sin conexión** cobró esa venta y todavía no la subió, al descartarla desde otra el cobro
llega rechazado y queda en la bandeja de esa PC. La confirmación lo avisa.

## Las que ya están

Las 26 viejas no se tocan solas: con el botón, las revisa Gross una por una.
