-- ═══════════════════════════════════════════════════════════════
-- DESCARTAR UNA VENTA DE LA COLA DE CAJA
--
-- Una venta enviada a caja que no se va a cobrar (se rehízo, el cliente
-- no volvió) quedaba esperando para siempre: no había cómo sacarla.
--
-- No alcanza con llamar a `anular_venta` desde la pantalla: esa anula
-- también una venta ya cobrada y no mira el permiso. Esta función exige
-- «ventas.anular», bloquea la venta y sólo la toma si SIGUE en la cola
-- (si otra caja la cobró un instante antes, no la toca), y sin pagos
-- cargados. Los pedidos de la tienda se cancelan desde Pedidos web, que
-- avisa al comprador.
-- Después usa `anular_venta`: queda anulada, no borrada.
-- ═══════════════════════════════════════════════════════════════

create or replace function public.descartar_venta_en_caja(p_venta_id uuid, p_motivo text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_venta public.venta;
begin
  if not app.tiene_permiso('ventas.anular') then
    raise exception 'No tenés permiso para anular ventas.';
  end if;
  if p_motivo is null or length(btrim(p_motivo)) < 3 then
    raise exception 'Hay que indicar el motivo.';
  end if;

  select * into v_venta from public.venta where id = p_venta_id for update;

  if v_venta.id is null then
    raise exception 'La venta no existe.';
  end if;
  if v_venta.estado = 'anulada' then
    raise exception 'La venta ya estaba descartada.';
  end if;
  if v_venta.estado <> 'en_caja' then
    raise exception 'La venta está % y ya no espera en la caja: no se descarta desde acá.', v_venta.estado;
  end if;
  if exists (select 1 from public.pedido_tienda t where t.venta_id = v_venta.id) then
    raise exception 'Es un pedido de la tienda: se cancela desde Pedidos web.';
  end if;
  -- El cobro sube en dos partes: primero los pagos y después el cobro. Con
  -- pagos cargados el cliente ya pagó y falta cerrar: no se descarta.
  if exists (select 1 from public.venta_pago p where p.venta_id = v_venta.id) then
    raise exception 'La venta ya tiene un cobro cargado: no se descarta.';
  end if;

  return public.anular_venta(p_venta_id, btrim(p_motivo));
end;
$$;

comment on function public.descartar_venta_en_caja is
  'Saca de la cola de la caja una venta que no se va a cobrar: la anula, con motivo. Pide el permiso de anular y que siga esperando; los pedidos de la tienda se cancelan desde Pedidos web.';

revoke all on function public.descartar_venta_en_caja(uuid, text) from public, anon;
grant execute on function public.descartar_venta_en_caja(uuid, text) to authenticated, service_role;
