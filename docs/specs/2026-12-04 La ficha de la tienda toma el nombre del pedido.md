---
tags: [spec, tienda, facturacion]
fecha: 2026-12-04
estado: aplicado en la base el 04/12 con OK (versión 20261204192414); la prueba pasó
---

# La ficha que creó la tienda toma el nombre del último pedido

## Qué pasó

El 04/12 Lucas compró en la tienda con su cuenta «Lucas Gross» y la factura (B 0006-00056248)
salió a nombre de «Administrador Gross», con su DNI.

El pedido de la tienda busca al cliente por documento. La primera compra con ese DNI (27/11,
WEB-000002) creó la ficha con el nombre que tenía entonces la cuenta de la tienda, y los cinco
pedidos siguientes reusaron la ficha tal cual. La caja factura con el nombre de la ficha, con y
sin conexión.

## Qué se descartó

Que la factura use el nombre de cada pedido en vez del de la ficha. Toca la facturación, la caja
y lo que baja a las PC, y empeora el caso común: un cliente del sistema viejo (hay unos 2.500)
que compra en la tienda como «juan» pasaría a facturarse así en vez de como «PÉREZ JUAN CARLOS».

## Qué se cambia

Una sola función de la base, `app.registrar_pedido_de_la_tienda` (migración `20261204190000`).
Cuando encuentra la ficha por documento, le pone el nombre que manda el pedido **sólo si**:

- la ficha la creó la tienda: no tiene código, no es mayorista y nació en el mismo instante que un
  pedido WEB (hoy son 3, una es la de Lucas);
- el pedido trae el mismo mail que la ficha (sin distinguir mayúsculas): quien sabe el DNI de
  otro no puede cambiarle el nombre comprando con ese DNI (lo marcó la revisión de seguridad);
- y nadie con usuario le cambió el nombre a mano (se mira en la auditoría).

La ficha de un cliente que el local ya tenía, o la que la oficina corrigió, no se toca. Las
facturas ya emitidas guardan su nombre y no cambian. El cambio de nombre baja a las PC como
cualquier edición de cliente.

La ficha de Lucas no se corrige sola hasta su próxima compra: si se quiere antes, se edita a mano
desde Clientes (y desde ahí la tienda ya no la pisa).

## Cómo se prueba

`supabase/pruebas/la-ficha-de-la-tienda-toma-el-nombre.sql`, después de la migración. Termina con
un error que dice «PRUEBA OK» y deshace todo. Cubre: la primera compra crea la ficha; la segunda
con otro nombre y el mismo mail lo actualiza sin duplicar la ficha; con otro mail no; una corrección a mano no se pisa; un cliente
con código conserva su nombre y el pedido queda en su ficha.

## Cómo volver atrás

```sql
do $$
declare v_def text := pg_get_functiondef('app.registrar_pedido_de_la_tienda(uuid, jsonb)'::regprocedure);
begin
  execute regexp_replace(v_def,
    '  -- La ficha que creó la tienda toma el nombre.*?\n  end if;\n', '', 's');
end $$;
```
