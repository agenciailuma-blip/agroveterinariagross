---
tags: [spec]
fecha: 2026-12-01
estado: arreglos 1 a 4 hechos y base aplicada; falta publicar la 0.28.1
---

# Auditoría de estadísticas e informes

Aviso de Gross (foto de Reportes): «Últimos 7 días $125.535.337,52, no se vendió tanto».

## La causa

Venta **MOS2-000169** (30/11, 08:44, mostrador 2, transferencia, Consumidor Final): 9.800 kg de
*AGILITY CAT x kg suelto URIN* (código 362) a $9.800 = **$96.040.000**. Es una cantidad mal
cargada (probablemente 1 kg = $9.800, a confirmar).

- ARCA rechazó la factura (10015: desde $10.000.000 hay que identificar al comprador). No hay CAE.
- La venta quedó cobrada, el stock del producto quedó en −9.822 y el importe está en la caja abierta
  desde el 30/11.
- Desde la pantalla no se puede anular: «Devolver» pide factura autorizada y `anular()`
  (`caja.ts`) no lo llama nadie.
- El número 55758 que ocupa el rechazado no traba la serie: `alinear_numeracion_comprobante` lo
  corre cuando le llega el turno.

Sin ella, los 7 días dan **$29.495.337,52**.

## Datos viejos

No hay: la primera venta, comprobante y movimiento de cuenta son del 25/11 (stock, 24/11).

Pruebas posteriores a la limpieza:

- Pedidos web con mail de prueba, cobrados y sin factura: WEB-000001 ($93.000), WEB-000009
  ($46.000), WEB-000010 ($602.000). Total $741.000.
- A confirmar: WEB-000008 ($21.200) y WEB-000011 ($46.000), cobrados sin factura; facturas reales
  de $10 de WEB-000002 y WEB-000003.
- Siete clientes activos con «prueba» en el nombre (no suman en ningún informe de ventas).

## Lo que cuadra (revisado contra la base)

Cobros contra total de cada venta; renglones contra total; saldo de stock contra movimientos; saldo
de cuenta corriente contra su libro y contra Reportes → Cuenta corriente; días en hora de Oberá.

## Errores de cálculo

1. **Excel para el contador y Facturas emitidas** (`libroIva.ts`: ventas, percepciones y compras):
   piden sin paginar y el servidor entrega hasta 1.000 filas. Con ~140 facturas por día, un mes
   quedaría cortado sin aviso. Diciembre se corta hacia el día 8.
2. **Inicio y Reportes → Resumen** (`metricas_de_venta`) no restan las devoluciones parciales;
   Reportes → Ventas sí. Hoy no hay ninguna devolución cargada.
3. **Reportes → Ventas, con/sin factura** (`reporte_ventas`): mira sólo `comprobante.venta_id`; las
   facturas agrupadas (`comprobante_venta`) saldrían «sin factura».
4. **Mayorista → Estadísticas** (`mayorista_estadisticas`): unidades y productos no restan
   devoluciones; el importe devuelto resta también el de ventas después anuladas (doble resta).
5. **Lo más vendido del mes:** ordena por cantidad mezclando kilos y unidades, y escribe «unid.».
6. **Por vendedor:** deja afuera las ventas web, así que no suma lo mismo que el mes.

## Para mirar con Gross (no son errores de cálculo)

- Cierres de caja del 25/11 y del 26–28/11 declarados en $5.000.000 justos: diferencias de
  +$2.699.450 y −$1.629.292.
- 26 ventas esperando en la caja hace más de un día ($923.305). No suman como vendidas.
- Margen y valor a costo siguen casi vacíos por falta de costos cargados.

## Plan (grande: base y caja)

1. ✅ **Hecho el 01/12 con OK:** MOS2-000169 anulada (`anular_venta`, a nombre de Francisco) y su
   comprobante `anulado`, probado antes en transacción deshecha y con la caja abierta. Verificado:
   el stock del 362 volvió a −22, los 7 días dan $29.773.487,52, no quedan comprobantes pendientes
   y la factura B siguió numerando (55759).
2. ✅ **Hecho el 01/12 con OK:** anulados WEB-000001, 000009 y 000010 (`pedido_web_cancelar`, probado
   antes en transacción deshecha): stock devuelto, sin mails ni comprobantes. Quedaron tres
   reintegros pendientes ($741.000) hasta que la tienda confirme que no hay plata que devolver o
   que la devolvió. Noviembre queda en $28.297.637,49.
3. Arreglos 1 a 4, **programados el 01/12** (versión 0.28.1): `todasLasFilas` en las tres descargas
   de `libroIva.ts` y la migración `20261201120000`, **aplicada el 01/12 con OK** tras pasar su
   prueba en la misma transacción (permisos sin cambios, sin datos de prueba). *Facturas emitidas* ya paginaba: el corte era sólo en las
   descargas para el contador.
4. ✅ **Aviso en el mostrador, programado el 01/12 con OK** (en la 0.28.1): antes de cobrar, enviar a
   caja, presupuestar o sacar la proforma, pregunta si algún renglón tiene 500 o más (unidades,
   kilos o litros) o supera $2.000.000. Ni Enter ni F10 la aceptan. También al corregir en la caja
   («+», «−» y agregar un producto), cuando el cambio vuelve alto al renglón. No cubre los pedidos
   mayoristas.
5. Errores 5 y 6, **programados el 01/12 con OK** (0.28.2, migración `20261201150000`,
   **aplicada el 01/12**, prueba en verde y función igual al archivo; falta publicar): lo más vendido ordenado por importe y con la unidad; fila «Tienda online» en Por
   vendedor.
6. DNI antes de cobrar desde $10.000.000, **programado el 01/12 con OK** (0.28.3):
   [[2026-12-01 DNI del comprador desde 10 millones]].
