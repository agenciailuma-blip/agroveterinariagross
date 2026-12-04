---
fecha: 2026-12-04
estado: aprobada el 04/12 («sin tocar la tienda»)
tamaño: grande (base de datos y sincronización)
---

# Reloj de sincronización de cada terminal

## El problema

Inicio avisa «El stock puede no estar actualizado: 4 terminales sin sincronizar desde hace 1.172
minutos» aunque las PC sincronizan bien cada minuto.

- `registrar_sincronizacion()` corre con los permisos de quien está usando la PC (`security
  invoker`). Guarda la constancia en `sincronizacion`, pero el `update` de
  `terminal.ultima_sincronizacion` choca con la regla `terminal_update`, que pide
  `configuracion.gestionar`. Con un vendedor en la PC el `update` no toca ninguna fila y no da
  error: el reloj queda clavado en la última vez que hubo un administrador.
- Visto el 04/12 a las 07:38: Mostrador 1 tuvo 712 sincronizaciones «ok» en 24 h y su reloj
  marca el 03/12 a las 12:05. Caja 3 (con administrador) está al día.
- Afecta al aviso de Inicio (`frescura_stock`, toma la más vieja) y puede afectar a la tienda
  (`app.frescura_de_canal`, toma la más nueva): si sólo hay vendedores conectados, la tienda pasa
  a «consultar disponibilidad» sin motivo.

## Lo segundo: el «parcial» de Caja 1

El 03/12, de 18:30 a 21:54, Caja 1 intentó cada minuto subir una operación `emitir_remito_directo`
que el servidor rechazó con 409 (número repetido: otro comprobante ya tiene esa serie y número).
Las demás operaciones de su cola se cortan detrás. La app lo anota como «parcial», pero **sin
mensaje**, y el servidor, al recibir un «parcial» sin mensaje, **borra** el último error de la
terminal. Desde la oficina no se ve nada.

## Qué se hace

1. **Migración** `20261204100000_reloj_de_sincronizacion.sql`: `registrar_sincronizacion()` pasa a
   `security definer`, con estos frenos:
   - sólo para un usuario activo (`app.es_usuario_activo()`);
   - sólo actualiza `ultima_sincronizacion` y `ultimo_error_sync` de la terminal que se informa,
     y sólo si está activa y no borrada;
   - mismos parámetros, misma respuesta: la app no cambia para este punto.
   - Un «parcial» no adelanta el reloj y deja el último error en blanco, como hoy: lo que ve la
     tienda no cambia. Su mensaje queda sólo en la bitácora `sincronizacion`.
2. **App** (`app/src/lib/local/sync.ts` y `SyncProvider.tsx`): el «parcial» manda el mensaje de la
   primera operación trabada (qué operación y qué dijo el servidor). Esto sí pide versión nueva.
3. **Prueba** `supabase/pruebas/reloj-de-sincronizacion.sql`: en una transacción que se deshace,
   con un usuario sin `configuracion.gestionar`, registra una sincronización y comprueba que el
   reloj avanzó; con «parcial» con mensaje, que el reloj no avanza, el error de la terminal queda
   en blanco y el mensaje queda en la bitácora.

## Decidido

«Sin tocar la tienda» (04/12): una operación trabada no hace que la tienda deje de confiar en el
stock. El mensaje del «parcial» va sólo a la bitácora.

## Riesgo aceptado

Cualquier usuario activo puede informar la sincronización de cualquier terminal: las PC son
compartidas y el usuario no está atado a una. Es el mismo criterio que `informar_estado_pc`. Con
una cuenta de empleado se podría falsear el semáforo o la frescura de la tienda, sin acceso a datos
ni a plata. Cerrarlo pide que cada PC tenga su propia identidad: cambio de diseño, aparte.

## Lo que no entra

- Destrabar el comprobante de Caja 1: hay que ver en esa PC cuál es (se ve cuando la prendan) y
  decidir si se renumera o se descarta. Va aparte, con datos reales y OK.
- El 404 de `api_tienda_estado_pedido` (la tienda pregunta por pedidos que no existen): es de la
  tienda, no del local.
