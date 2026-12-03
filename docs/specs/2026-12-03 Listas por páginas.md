---
tags: [spec, pantallas]
fecha: 2026-12-03
estado: programada (0.28.9, migración aplicada el 03/12 con OK)
---

# Listas por páginas

Pedido del usuario del 03/12: las listas largas (Productos, Comprobantes y otras) van por páginas,
y queda como estándar de la fábrica (regla 17 del meta-harness, junto a la 16 del orden por
columna). Decidido: **50 filas por página, páginas numeradas, todo en una versión.**

## Qué pasa hoy

Casi todas las listas **se cortan sin avisar** y el orden por columna ordena sólo lo que se trajo:

- Productos muestra 100 de 2.367; Clientes, 100 de 2.575. Ordenar por precio ordena esos 100.
- Facturación muestra 200 de 1.096 comprobantes; No fiscales y Remitos, 200; Compras, 100;
  Entradas y salidas, Transferencias y Tomas de inventario, 50; Stock, 500.
- Las que «no tienen tope» igual se cortan en 1.000 filas, el máximo que entrega la base por
  pedido: cheques en cartera, deuda de clientes, vencidos, saldos y movimientos de proveedores,
  fiados, calendario, líneas de una toma.
- Mayorista, Cobros, Pedidos web, Pedidos a proveedor, Órdenes internas, Recibos, Auditoría y
  Cierres de caja cortan en 200 a 500 dentro de la consulta.
- Clientes «sólo con deuda» filtra después de cortar en 100: puede mostrar menos de los que hay.

## Qué se ve

Abajo de cada lista larga: «51–100 de 1.234» y `‹ Anterior · 1 … 4 [5] 6 … 25 · Siguiente ›`.
Con una sola página, sólo el total. A 375 px: `‹ 5 de 25 ›`. Cambiar la búsqueda, un filtro o el
orden vuelve a la página 1; abrir un registro y volver deja la misma página. El orden por columna
pasa a ser de **todos** los registros. Desaparecen los «últimos 50» y «mostrando 100 de…».

## Cómo

1. **Una pieza para todas:** `usePaginado` (página actual, 50 por página, vuelve a 1 cuando
   cambian búsqueda, filtros u orden) y el componente `Paginador`, al lado de `useOrden` y
   `EncabezadoOrdenable`. `useOrden` suma un modo «ordena la base»: la columna elegida viaja a la
   consulta en vez de ordenar en pantalla.
2. **La base trae sólo la página**, con el total: `.range()` y `count` en las consultas directas;
   en las funciones de la base (Mayorista, Recibos, Auditoría, etc.) se cambia el tope fijo por
   «desde / cuántos» y devuelven el total. Esas funciones van en una migración.
3. **Orden de texto en la base igual que en pantalla:** sin distinguir mayúsculas ni acentos y con
   números en orden natural (`AB 9` antes que `AB 10`). Se resuelve en la misma migración, sin
   tocar los datos guardados.
4. **Las que necesitan todo igual** (el buscador de comprobantes, que suma totales, agrupa e
   imprime) siguen trayendo todo, sin el corte de 1.000, y paginan en pantalla.
5. **Filtros que hoy se aplican en pantalla** (Clientes con deuda, ventas sin facturar, remitos sin
   cobrar, vencidos) pasan a la base, para que el total y las páginas sean ciertos.

## Qué listas

**Van por páginas (crecen):** Productos (y dados de baja), Clientes, Vencidos, Compras, Costos
por proveedor, Proveedores, Entradas y salidas, Transferencias, Stock, Tomas de inventario y sus
líneas, Facturación (comprobantes y ventas sin facturar), No fiscales, Remitos (y sin cobrar),
Comprobantes emitidos y Percepciones, Cheques, Calendario, Fiados, Cierres de caja, Recibos,
Mayorista (pedidos y cobros), Pedidos web, Pedidos a proveedor, Órdenes internas, Auditoría,
deuda de clientes (Reportes), cuenta corriente del cliente y del proveedor, historial de stock y
de costos de un producto (el «ver más» pasa a páginas).

**Quedan como están (cortas o del momento):** puntos de venta, usuarios, depósitos, cajas y
mostradores, listas de precios, sectores, listas mayoristas, cola de la caja, emitidas en el corte
y pendientes de subir (las dos últimas viven en la PC sin conexión).

## Zonas delicadas

Se tocan para leer, no para cobrar ni facturar: `facturacion.ts`, `cheques.ts`, `cierreCaja.ts`,
`deuda.ts`, `fiados.ts`, `cuentaProveedores.ts`, `costos.ts`, y una migración que cambia funciones
de lectura de la base. Nada cambia cómo se emite, cobra o guarda.

## Cómo se prueba

- Pruebas de `usePaginado` y `Paginador` (bordes: 0, 1, 50, 51 filas; última página; volver a 1).
- La migración con su prueba en el mismo envío, contra la base real y deshaciendo todo: cada
  función devuelve la página pedida y el total correcto, y el orden natural del texto.
- Cada pantalla, en el navegador con la sesión del usuario, a computadora y 375 px: pasar de
  página con un orden puesto y comprobar que la página 2 sigue a la 1.
- Revisores: código, seguridad (funciones de la base) y uso.
