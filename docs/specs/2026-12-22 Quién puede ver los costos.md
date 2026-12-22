---
tags: [spec, seguridad, permisos, costos]
estado: en curso — paso 1 aplicado (22/12), paso 2 programado (0.40.0), falta el paso 3
pedido: 2026-12-22
---

# Quién puede ver los costos

Tamaño: **grande** (permisos, base de datos y lo que bajan las PC del mostrador).

> **Dónde está (22/12):** con el OK del usuario se aplicó el **paso 1** en producción y se programó el
> **paso 2** (0.40.0). El **paso 3** espera que todas las PC tengan la 0.40.0 y lleva otro OK. Hasta
> entonces, el costo del producto se puede seguir leyendo consultando la base directo.

El pedido era cerrar el costo guardado en cada renglón de venta. Al revisarlo apareció que ese es
el agujero más chico: **el costo de cada producto está más a mano, y sin saber nada de
programación.** Cerrar sólo el de las ventas no cambiaría casi nada.

## Lo que se encontró (22/12)

Revisado en el código y en los permisos de la base, sólo leyendo. No se probó entrando como Cajero.

| Dónde está el costo | Quién llega hoy | Cómo |
|---|---|---|
| **Productos → bajar la planilla** (Excel con el costo de todo el catálogo) | Vendedor, Cajero, Encargado | Un botón en pantalla |
| **Stock → «Reponer costaría»** | Los mismos | En pantalla: con lo que falta, se saca el costo |
| **Inventario → diferencias en pesos** | Los mismos | En pantalla: igual, dividiendo |
| La copia del catálogo en cada PC | Quien use esa PC | Abriendo los datos del navegador |
| La ficha del producto en la base (`producto`) | Los mismos | Consultando la base directo |
| Cada renglón de venta (`venta_linea`) | Vendedor y Cajero | Consultando la base directo |
| Historial de aumentos (`aumento_precio_linea`) | Vendedor, Cajero, Encargado | Consultando la base directo; hoy está vacío |

Lo que está bien: Reportes, Compras, los pedidos a proveedores y la auditoría piden su permiso
también en la base. El Vendedor de calle no llega a ningún costo. La tienda online tampoco.

Hoy hay 210 productos con costo, de 2.352, y 728 renglones de venta. Cuantos más se carguen, más
importa.

## La regla que se propone

**Ve costos quien tiene «Ver reportes» o «Ver compras».** Con los roles de hoy:

- **Administrador:** todo, como ahora.
- **Encargado:** el costo de los productos, porque ya lo ve en Compras. El margen de las ventas no.
- **Vendedor y Cajero:** ningún costo.

El costo guardado en cada venta queda sólo para «Ver reportes».

## Qué cambia en pantalla para Vendedor y Cajero

- La planilla de Productos se baja igual, sin las columnas de costo.
- En Stock desaparece «Reponer costaría».
- En Inventario se ven las diferencias en unidades, no en pesos.
- Vender, cobrar, corregir una venta y trabajar sin internet: igual que hoy.

## Orden de aplicación

El orden importa: las PC piden el costo cada vez que actualizan el catálogo. Si se cierra la base
antes de que tengan la versión nueva, **dejan de recibir precios y productos nuevos**.

1. **La base, primera parte. No hace falta versión nueva.** El costo de cada venta pasa a una tabla
   aparte que sólo se lee con «Ver reportes», y Stock e Inventario dejan de entregar el costo a
   quien no puede verlo. Ninguna versión instalada pide el costo de las ventas. Hasta el paso 2,
   Stock le dirá «sin costo cargado» a un vendedor, e Inventario le mostrará las diferencias en $ 0.
2. **Versión nueva de la app.** Deja de bajar el costo a las PC, borra el que ya tenían, y saca las
   columnas a quien no corresponde. La publica el usuario, como siempre.
3. **La base, segunda parte: se cierra el costo del producto.** Recién cuando todas las PC y las
   pestañas del navegador tengan la versión nueva. El sistema ya anota qué versión usa cada una:
   el 22/12 Caja 1 y Mostrador 1 tenían la 0.38.0; Caja 2 y Mostrador 2 (por navegador), la 0.37.3.

El problema queda resuelto del todo recién con el paso 3. Los pasos 1 y 3 llevan OK por separado.

## Riesgos

| Riesgo | Cómo se evita |
|---|---|
| Una PC vieja deja de actualizar precios | El paso 3 espera a que estén todas, mirando la versión de cada una |
| **Corregir una venta en la caja deja de andar** | Esa función lee el renglón y el producto enteros con los permisos del cajero. Por eso el costo de las ventas va a una tabla aparte, y antes del paso 3 se corrige la función |
| También pasan por ahí el remito directo, dar de baja productos, importar la planilla y aplicar el precio sugerido | Se corrigen y se prueban antes del paso 3 |
| Los reportes de margen cambian | Se comparan los números antes y después: tienen que dar idénticos |
| Stock más lento | Se mide antes y después |

**No se puede deshacer lo ya bajado:** si alguien tiene un Excel viejo con costos, lo sigue teniendo.

**Volver atrás:** el paso 1 devuelve la columna desde la tabla nueva; el paso 3 se revierte
devolviendo el permiso de lectura. En ninguno se borra un costo.

## Cómo se prueba

Una prueba en `supabase/pruebas/` que entra como cada rol y deshace todo al final (corre contra la
base real, así que va con el OK del paso):

- Vendedor y Cajero no leen el costo por ninguno de los lugares de la tabla de arriba.
- Encargado ve el del producto y no el de las ventas. Administrador ve todo.
- Cajero carga, corrige y cobra una venta; el costo se guarda igual.
- Los dos reportes de margen dan lo mismo que antes.
- La consulta exacta que hace una PC con la versión anterior sigue andando después del paso 1.

Además, los revisores de código, seguridad, uso y diseño, y las pantallas a 375 px.

---

## Detalle técnico (para quien lo programe)

**Por qué no alcanza con quitar la lectura de la columna `venta_linea.costo`.**
`editar_venta_en_caja` no es `security definer` y hace `select * into v_linea from venta_linea`:
fallaría para todos. Tampoco sirve endurecer `venta_linea_select`: esconde renglones enteros, no
una columna, y la caja los necesita.

**Paso 1**
- Tabla `venta_linea_costo (venta_linea_id` clave, con borrado en cascada`, costo)`, RLS con
  `reportes.ver`, sin escritura para `authenticated` ni nada para `anon`.
- Copiar los costos, reemplazar `app.costo_del_renglon()` por un trigger `after insert or update`
  `security definer` con la misma regla (sólo recalcula si cambia el producto), pasar
  `reporte_ventas(date,date)` y `reporte_equipo_vendedores(date,date,text)` a la tabla nueva, y
  recién ahí quitar la columna. Todo en una transacción.
- `app.puede_ver_costos()` = `reportes.ver` o `compras.ver`. `vista_stock` (`costo`,
  `margen_sobre_costo`, `margen_real`, `desvio_margen`, `precio_sugerido`),
  `vista_stock_por_deposito`, `vista_inventario_linea` y `vista_inventario` toman el costo de una
  función `security definer` que devuelve vacío sin permiso. Mismas columnas y orden: las versiones
  viejas las piden. Resolver el permiso una vez por consulta, no por fila.
- `aumento_precio_linea_select`: exigir además `app.puede_ver_costos()`. La app no la lee directo.

**Paso 2: lo que hoy pide el costo a `producto`**
- `lib/local/sync.ts:61`: sacar `costo` y `margen_sobre_costo`, y borrar los que ya estaban en la PC
  en cada arranque (`borrarCostosGuardados`; no hizo falta volver a bajar el catálogo). Nada del
  trabajo sin conexión usa esos dos campos.
- `lib/api/catalogo.ts:318` (`select('*')`, la ficha), `:676` y `:690` (el envase);
  `lib/api/compras.ts:379`; `lib/api/importacion.ts:199` (la planilla);
  `lib/api/reportes.ts:1037` (filtra por costo: el permiso también se exige en el filtro). Pasan a
  leerlo de `vista_stock`, que ya lo entrega según el permiso.
- `pages/Stock.tsx`, `pages/Inventario.tsx` y `lib/importacion/planillasDeMaestros.ts:44`: ocultar.
- `venta_linea` se lee siempre con columnas nombradas y nunca con `costo` (`lib/api/caja.ts:258` y
  `:552`, `lib/api/comprobante.ts:164`, `lib/local/sync.ts:465`, `mails-pedidos`): no se toca.

**Paso 3**
- `aplicar_precio_sugerido` pide sólo `productos.editar`: con margen 0, el precio sugerido es el
  costo. Exigir también `app.puede_ver_costos()` (hoy ese permiso lo tiene sólo Administrador).
- «Ver auditoría» muestra los cambios de costo, y `recibir_mercaderia` devuelve el costo anterior.
  Hoy, sólo Administrador: no dar esos permisos creyendo que no muestran costos.
- `revoke select on producto` a `authenticated` y `anon`, y `grant select` de todas las columnas
  menos `costo` y `margen_sobre_costo`. Quitar sólo la columna no hace nada mientras exista el
  permiso sobre la tabla entera.
- Antes: columnas nombradas en `editar_venta_en_caja`, `emitir_remito_directo` y
  `dar_de_baja_productos`; `importar_productos` y `aplicar_precio_sugerido` leen el costo con los
  permisos de quien los llama.
- **Trampa que queda:** cada columna nueva de `producto` va a necesitar su `grant select`. Sumarla a
  `docs/30 · Trampas/El costo de un producto.md`.
