---
tags: [spec, reportes, mayorista]
estado: programada (22/12, app 0.39.0), migración aplicada, falta publicar
pedido: 2026-12-22
---

# Reportes separados: la veterinaria por un lado, el mayorista por el otro

Dos audios de Lucas del 22/12:

1. Que Reportes sea «pura y exclusiva de la veterinaria», y que los mismos reportes, pero del
   mayorista, estén dentro de Mayorista. Hoy el ticket promedio y los horarios se mezclan.
2. No entiende el «Cobrado 43 %» de Mayorista → Estadísticas al lado de la deuda.

## Lo que dicen los datos (22/12, sólo lectura)

**La mezcla.** Diciembre, ventas cobradas, sin restar devoluciones:

| | Ventas | Vendido | Ticket promedio |
|---|---|---|---|
| El local | 2.925 | $ 97.684.762 | $ 33.396 |
| Tienda online | 13 | $ 706.610 | $ 54.355 |
| Mayorista | 58 | $ 25.467.474 | $ 439.094 |
| Todo junto (lo que se ve hoy) | 2.996 | $ 123.858.846 | $ 41.341 |

Las 67 ventas a clientes mayoristas de toda la historia salieron de un pedido mayorista: separar por
pedido o por cliente da lo mismo hoy. Se separa por pedido, como ya hace `reporte_ventas`.

**El 43 % está bien calculado, pero compara cosas distintas:**

| | Vendido a cuenta | Falta cobrar |
|---|---|---|
| Diciembre | $ 25.467.474,06 | $ 14.410.667,39 |
| Antes de diciembre | $ 4.899.361,55 | $ 4.635.905,07 |
| Saldo a favor de tres clientes | | −$ 1.080,13 |
| **Deuda hoy** | | **$ 19.045.492,33** |

De diciembre se cobraron $ 11.056.806,67: el 43 %. La deuda de hoy incluye además lo que quedó de
noviembre, y por eso no se puede restar una de la otra.

**«Pedido anterior».** Son unos $ 13 millones de los 25 vendidos en diciembre, cargados entre el 3 y el
22/12 con ese producto genérico. Si son pedidos de antes de usar el sistema, inflan lo vendido del
mes y encabezan «Lo más vendido». Hay que preguntárselo a Lucas; no se toca nada hasta saberlo.

## Qué se haría

### Reportes: sólo la veterinaria (local y tienda online)

- **Resumen:** ventas de hoy, 7 días y mes, y la cuenta corriente, sin el mayorista.
- **Ventas:** todo sin el mayorista: total, ticket, gráfico, canales (quedan dos), rubros, margen, cómo
  pagan, cuándo hay movimiento, lo que más pesa y clientes que dejaron de venir. «Se compran
  juntos» ya lo excluye.
- **Equipo:** sin las ventas mayoristas. Cambian los números de Lucas (52 ventas) y de Facundo Sosa (15).
- **Mercadería:** no cambia. El stock es uno solo, y para saber cuánto dura cuenta lo que sale por los dos
  lados.

### Mayorista → Estadísticas: lo mismo, del mayorista

- La pantalla actual queda como **Resumen**. Se suma **Ventas**, con los mismos reportes que tiene
  la veterinaria, incluido «Se compran juntos», y **quién vendió**.
- La lista por cliente, ciudad, ruta o zona pasa a ordenarse por columna y va de a 50.
- **Quién lo ve:** el Resumen, los mismos que hoy. Ventas, sólo con «Ver reportes» (hoy, el
  Administrador), porque muestra costos y margen.

### El cobrado, que se entienda

- La tarjeta pasa a «Cobrado de lo vendido a cuenta»: **$ 11.056.807**, y abajo «43 % de
  $ 25.467.474. Faltan $ 14.410.667».
- «Deuda hoy» suma el desglose: «$ 14.410.667 de este período y $ 4.635.905 de antes u otros cargos». En un
  período que ya terminó, lo que no es suyo se dice «de otras fechas».

### No cambia

- **Inicio** sigue mostrando todo junto: es la plata que entró en el día. Lo dice en pantalla.
- **Facturación y las descargas del contador** siguen con todo.

## La base (zona delicada)

- Una migración de funciones de sólo lectura. No cambia tablas ni datos.
- Las funciones de reportes suman un parámetro opcional de parte (veterinaria o mayorista). Sin él
  devuelven lo de hoy, así las PC con la versión anterior siguen andando. Hay que evitar que queden
  dos versiones de la misma función, porque la API no sabría cuál llamar.
- Cobros con recibo: se separan por el cliente del recibo (mayorista o no).
- Se comprueba que veterinaria + mayorista dé exactamente el total de hoy, en cada reporte.
- Orden: OK, migración en producción, y después se publica la versión.
