---
tags: [spec, reportes]
estado: programada (0.35.0), aprobada por el usuario el 21/12; migración aplicada en producción el 21/12
pedido: 2026-12-21
---

# Estadísticas del equipo — empezando por los vendedores

Pedido del usuario (21/12): en Reportes, un espacio para llevar el control del equipo. Se empieza
por los vendedores; a medida que crezcan el personal y los roles se suman reportes de cada uno
(caja, depósito, reparto). Datos simples y también avanzados.

## Dónde va

Una pestaña nueva en Reportes: **Equipo**, al lado de Resumen, Mercadería y Ventas
(`?ver=equipo`). Adentro, una barra de secciones que hoy tiene una sola, **Vendedores**, y deja
lugar para las que vengan (Cajeros, Depósito…) sin rearmar la pantalla.

Arriba, el mismo selector de período que la pestaña Ventas (este mes, mes pasado, tres meses,
este año, o un rango) y la comparación contra el período anterior que se está sumando en paralelo
(`periodoAnterior`, `anteriorCompleto`).

## Lo simple: la tabla de vendedores

Una fila por persona, ordenable por cualquier columna (flechitas) y paginada de a 50:

| Columna | Qué es |
|---|---|
| Vendedor | Nombre (y rol en gris) |
| Ventas | Cantidad de ventas cobradas |
| Vendido | Lo cobrado menos lo devuelto, con la flecha contra el período anterior |
| Parte del total | Qué porcentaje de lo vendido en el período hizo |
| Ticket promedio | Vendido ÷ ventas |
| Productos por venta | Renglones promedio de cada venta |
| Días con ventas | En cuántos días distintos vendió |
| Por día trabajado | Vendido ÷ días con ventas (compara justo a quien trabaja menos días) |

Arriba de la tabla, cuatro tarjetas: vendido por el equipo, ventas, ticket promedio y quién vendió
más. En el celular la tabla pasa a tarjetas, una por vendedor (regla de 375 px).

## Lo avanzado: la ficha de cada vendedor

Al tocar un nombre se abre su ficha, con el mismo período:

1. **Cómo viene, semana a semana**: barras de lo vendido por semana, con la línea del promedio del
   equipo para leerlo en contexto.
2. **Cuándo vende**: cuadro de días de la semana × franjas horarias, más oscuro donde más vende.
   Sirve para armar turnos.
3. **Qué vende**: lo vendido por categoría y sus 10 productos más vendidos.
4. **Margen que deja**: ganancia bruta de sus ventas (precio menos costo de hoy, como el margen de
   la pestaña Ventas) y el porcentaje. Un vendedor que vende mucho a precio de lista no es lo mismo
   que uno que vende mucho con rebaja.
5. **Precios cambiados**: cuántos renglones vendió con un precio distinto al de la lista y cuánto
   se dejó de cobrar por eso, con la lista de esos renglones (producto, precio de lista, precio
   cobrado, motivo). Es el control más útil: hoy hay 300 renglones así y nadie los mira juntos.
6. **Anuladas, devueltas y sin terminar**: ventas anuladas (cantidad e importe), devoluciones de
   sus ventas, y ventas que quedaron en borrador sin llegar a la caja.
7. **Clientes**: cuántos clientes distintos atendió, cuántas ventas fueron a un cliente con nombre y
   cuántas a consumidor final, y cuánto vendió a cuenta corriente.

Todo se puede bajar a Excel, como el resto de Reportes.

## Qué dicen los datos de hoy (mirado en la base, sólo lectura)

- Vendieron con su nombre: Lucas Gross (1.800 ventas), Lucas Peripichay (708), Ruben Miño (609,
  rol Cajero), José Quipildor (312), Facundo Sosa (12, vendedor de calle, ticket alto), «Mostrador 1
  y 2» (1) y 10 ventas sin vendedor.
- **Hasta el 05/12 casi todo quedaba a nombre de Lucas Gross**: los demás aparecen recién desde
  ese día, cuando empezaron a vender con su PIN. Antes de esa fecha la comparación entre vendedores
  no sirve.

## Cómo se hace

- Una función nueva en la base, `reporte_equipo_vendedores(desde, hasta)`, de sólo lectura: arma
  todo lo de arriba en una sola consulta. Es una **migración** (zona delicada), por eso el pedido es
  **grande** y espera OK.
- La pantalla en `components/ReporteEquipo.tsx`, los cálculos en `lib/api/equipo.ts` con sus
  pruebas, y una vista con datos inventados en `app/pruebas/vista/`.
- Sin cambios en ventas, caja ni sincronización: sólo se lee.

## Lo que decide el usuario

Aprobado el 21/12 tal como se recomienda abajo. En la revisión, «precios cambiados» pasó a comparar el
precio acordado (a nivel contado) contra el de la lista, y dice quién lo cambió si no fue el vendedor.

1. **Quién lo ve.** Recomendación: sólo quien tiene «Ver reportes» y «Ver todas las ventas»
   (administradores y encargado). Un vendedor no ve los números de sus compañeros.
2. **Desde cuándo cuenta.** Recomendación: mostrar todo, pero no comparar ni armar el ranking con
   días anteriores al 05/12, con un aviso de por qué.
3. **Quiénes aparecen.** Recomendación: todo el que vendió, sea cual sea su rol (Ruben es Cajero y
   vende); las cuentas compartidas («Mostrador 1 y 2», «Caja 1») y las ventas sin vendedor juntas al
   final, en gris, sin entrar en el «quién vendió más».

## Para más adelante (no entra ahora)

Metas por vendedor y cuánto le falta, comisiones, y las secciones de los otros roles (cajeros:
diferencias de caja y tiempos de cobro; depósito: remitos y recepciones).
