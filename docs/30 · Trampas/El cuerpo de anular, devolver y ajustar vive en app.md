---
tags: [trampa, base]
actualizado: 2026-12-01
---

# El cuerpo de anular con nota de crédito, devolver por partes y ajustar el total vive en `app`

Desde `20261201210000` esas tres funciones tienen dos partes:

- `public.anular_venta_con_nota_credito`, `public.devolver_lineas_de_venta` y
  `public.ajustar_total_venta`: sólo **revisan el permiso** y llaman a la de adentro. Es lo que llama
  la app.
- `app.*_sin_control`: el cuerpo de siempre, sin permiso de ejecución para nadie de afuera.

**La trampa:** las migraciones viejas (`20260824…`, `20260928170000`, `20260813170000`) siguen
mostrando el cuerpo con el nombre de `public`. Si alguien lo copia en un
`create or replace function public.…`, **borra el control de permiso sin enterarse**.

Para cambiar su lógica, se cambia `app.*_sin_control`. Para cambiar quién puede, el envoltorio.
`public.anular_venta` ya no la llama nadie de afuera: la usan las funciones con permiso.
