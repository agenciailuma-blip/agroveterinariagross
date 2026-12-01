-- ═══════════════════════════════════════════════════════════════
-- ANULAR, DEVOLVER Y AJUSTAR UNA VENTA PIDEN SU PERMISO EN LA BASE
--
-- Cuatro funciones no revisaban ningún permiso: sólo lo miraba la
-- pantalla, y cualquiera con sesión podía llamarlas desde la consola
-- del navegador (anular una venta cobrada, hacer una nota de crédito,
-- cambiar un total).
--
-- · `anular_venta` deja de poder llamarse desde afuera. La usan las
--   funciones que ya piden permiso (descartar, a convenir, cancelar un
--   pedido web) y la nota de crédito de abajo.
-- · `anular_venta_con_nota_credito` y `devolver_lineas_de_venta` piden
--   «ventas.anular» y, si hay factura (la nota de crédito la toca),
--   «facturacion.emitir»: lo mismo que ya pide cancelar un pedido web.
-- · `ajustar_total_venta` pide «ventas.ajustar_total».
--
-- Sin reescribir sus cuerpos: cada una pasa a `app` con otro nombre, sin
-- permiso de ejecución para nadie de afuera, y en `public` queda una
-- función con el mismo nombre y los mismos parámetros que revisa el
-- permiso y la llama. Las pantallas no cambian de llamada.
-- ═══════════════════════════════════════════════════════════════

revoke all on function public.anular_venta(uuid, text) from public, anon, authenticated;
grant execute on function public.anular_venta(uuid, text) to service_role;

-- ─── Anular con nota de crédito ───

alter function public.anular_venta_con_nota_credito(uuid, text) set schema app;
alter function app.anular_venta_con_nota_credito(uuid, text) rename to anular_venta_con_nota_credito_sin_control;
revoke all on function app.anular_venta_con_nota_credito_sin_control(uuid, text) from public, anon, authenticated;

create function public.anular_venta_con_nota_credito(p_venta_id uuid, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.tiene_permiso('ventas.anular') then
    raise exception 'No tenés permiso para anular ventas.';
  end if;
  if exists (select 1 from public.comprobante c
             where c.venta_id = p_venta_id
               and c.estado in ('autorizado', 'informado', 'contingencia'))
     and not app.tiene_permiso('facturacion.emitir') then
    raise exception 'La venta está facturada, y anularla emite una nota de crédito: hace falta el permiso para facturar.';
  end if;

  return app.anular_venta_con_nota_credito_sin_control(p_venta_id, p_motivo);
end;
$$;

comment on function public.anular_venta_con_nota_credito(uuid, text) is
  'Revisa el permiso y llama a app.anular_venta_con_nota_credito_sin_control. El cuerpo se cambia ALLÁ: copiarlo acá borraría el control.';

revoke all on function public.anular_venta_con_nota_credito(uuid, text) from public, anon;
grant execute on function public.anular_venta_con_nota_credito(uuid, text) to authenticated, service_role;

-- ─── Devolver por partes ───

alter function public.devolver_lineas_de_venta(uuid, jsonb, text) set schema app;
alter function app.devolver_lineas_de_venta(uuid, jsonb, text) rename to devolver_lineas_de_venta_sin_control;
revoke all on function app.devolver_lineas_de_venta_sin_control(uuid, jsonb, text) from public, anon, authenticated;

create function public.devolver_lineas_de_venta(p_venta_id uuid, p_lineas jsonb, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.tiene_permiso('ventas.anular') then
    raise exception 'No tenés permiso para registrar devoluciones.';
  end if;
  if (app.factura_de_venta(p_venta_id)).id is not null
     and not app.tiene_permiso('facturacion.emitir') then
    raise exception 'La venta está facturada, y la devolución emite una nota de crédito: hace falta el permiso para facturar.';
  end if;

  return app.devolver_lineas_de_venta_sin_control(p_venta_id, p_lineas, p_motivo);
end;
$$;

comment on function public.devolver_lineas_de_venta(uuid, jsonb, text) is
  'Revisa el permiso y llama a app.devolver_lineas_de_venta_sin_control. El cuerpo se cambia ALLÁ: copiarlo acá borraría el control.';

revoke all on function public.devolver_lineas_de_venta(uuid, jsonb, text) from public, anon;
grant execute on function public.devolver_lineas_de_venta(uuid, jsonb, text) to authenticated, service_role;

-- ─── Ajustar el total ───

alter function public.ajustar_total_venta(uuid, numeric, text, uuid) set schema app;
alter function app.ajustar_total_venta(uuid, numeric, text, uuid) rename to ajustar_total_venta_sin_control;
revoke all on function app.ajustar_total_venta_sin_control(uuid, numeric, text, uuid) from public, anon, authenticated;

create function public.ajustar_total_venta(
  p_venta_id uuid,
  p_nuevo_total numeric,
  p_motivo text,
  p_usuario_id uuid default null
)
returns numeric
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.tiene_permiso('ventas.ajustar_total') then
    raise exception 'No tenés permiso para cambiar el total de una venta.';
  end if;

  return app.ajustar_total_venta_sin_control(p_venta_id, p_nuevo_total, p_motivo, p_usuario_id);
end;
$$;

comment on function public.ajustar_total_venta(uuid, numeric, text, uuid) is
  'Revisa el permiso y llama a app.ajustar_total_venta_sin_control. El cuerpo se cambia ALLÁ: copiarlo acá borraría el control.';

revoke all on function public.ajustar_total_venta(uuid, numeric, text, uuid) from public, anon;
grant execute on function public.ajustar_total_venta(uuid, numeric, text, uuid) to authenticated, service_role;
