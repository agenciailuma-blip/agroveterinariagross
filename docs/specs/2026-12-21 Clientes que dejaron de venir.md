---
tags: [spec, reportes]
estado: programada en la 0.36.0 (21/12), migración aplicada
pedido: 2026-12-21
---

# Clientes que dejaron de venir, y las ventas día por día

Pedido del usuario (21/12), junto con la comparación contra el período anterior y «Cuánto dura el
stock» (esos dos ya están programados, en la 0.34.0). Estas dos partes necesitan funciones nuevas
en la base, así que esperan el OK.

## Lo que hay hoy en los datos

- Ventas desde el **25/11/2026**: menos de un mes de historia.
- El **92 %** de las ventas es a «Consumidor final». Hay 156 clientes con nombre y sólo 34
  compraron 3 veces o más.

Consecuencia: la lista de clientes que dejaron de venir **va a salir vacía o casi vacía hasta
febrero**. La pantalla lo dice («Todavía hay poca historia: los clientes empiezan a aparecer
cuando haya…») en vez de mostrar una lista vacía sin explicación.

## 1. Clientes que dejaron de venir

**Dónde:** Reportes → Ventas, abajo de todo, sección «Clientes que dejaron de venir». Es la lista
para llamarlos.

**Qué cuenta como «dejó de venir»** (recomendado):

- cliente con nombre (sin el «Consumidor final» genérico);
- compró en **3 días distintos o más** (dos tickets el mismo día son una visita);
- lleva sin comprar **más del doble de lo que suele tardar en volver, y al menos 30 días**.

Ejemplo: uno que viene cada 10 días aparece a los 30 días sin venir; uno que viene cada 25 días,
a los 50.

**Columnas** (ordenables, de a 50 por página, y a Excel): Cliente (y «mayorista» si lo es) ·
Teléfono · Última compra · Viene cada (días) · Días sin venir · Compró en total. En el celular:
cliente con el teléfono debajo, y días sin venir.

**Quién lo ve:** quien tiene permiso de reportes **y** de ver clientes (muestra teléfonos).

## 2. Ventas día por día

**Dónde:** Reportes → Ventas, arriba, debajo de «Total del período». Barras con lo vendido cada
día del período elegido, y una línea con el período anterior cuando se puede comparar. Al tocar
una barra, el día y el importe. Dibujado a mano como los otros gráficos de la app, sin librerías.

## La base

Migración `supabase/migrations/20261221130000_clientes_que_no_vuelven_y_ventas_por_dia.sql`:

- `reporte_clientes_frecuencia()`: por cliente con nombre, visitas, primera y última compra y
  total. El criterio lo aplica la pantalla, así se ajusta sin tocar la base.
- `reporte_ventas_por_dia(desde, hasta)`: lo vendido menos lo devuelto de cada día, con las
  mismas cuentas que `reporte_ventas`.

Las dos son **sólo de lectura**, no cambian tablas ni funciones existentes; para volver atrás
alcanza con borrarlas. Orden: primero la migración, después publicar.

## Decisiones para el usuario

1. El criterio de «dejó de venir» (arriba). Recomendado: 3 visitas, el doble del ritmo y 30 días
   como mínimo.
2. Quién lo ve. Recomendado: reportes + ver clientes.
3. Aplicar la migración en producción (sólo agrega dos funciones de lectura).
