-- Los días y horarios de más movimiento (pedido del 21/12): cuántas ventas
-- y cuánta plata por día de la semana y hora, para Reportes → Ventas.
-- Sólo lectura.
--
-- · Las ventas cobradas, con el mismo canal que reporte_ventas (local,
--   online, mayorista).
-- · El período, el día y la hora salen de cuando se cargó la venta
--   (ocurrido_en, en hora de Argentina): el momento en que el cliente
--   estaba en el mostrador. Así un sábado cobrado el lunes no aparece como
--   sábado en un período sin sábados. Por eso el total puede diferir en
--   poco de «Ventas del período», que va por el día del cobro.
-- · Lo devuelto no se resta: se mira el movimiento, no la plata neta.
--
-- Volver atrás: drop function public.reporte_ventas_por_hora(date, date).

create or replace function public.reporte_ventas_por_hora(p_desde date, p_hasta date)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Argentina/Buenos_Aires';
begin
  if not app.tiene_permiso('reportes.ver') then
    raise exception 'No tenés permiso para ver los reportes.';
  end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'El período no se entiende.';
  end if;

  return coalesce((
    select json_agg(json_build_object(
      'canal', h.canal, 'dia', h.dia, 'hora', h.hora, 'ventas', h.ventas, 'vendido', round(h.vendido, 2)
    ) order by h.canal, h.dia, h.hora)
    from (
      select
        case
          when exists (select 1 from public.pedido_tienda t where t.venta_id = v.id) then 'online'
          when exists (select 1 from public.pedido_mayorista pm where pm.venta_id = v.id) then 'mayorista'
          else 'local'
        end as canal,
        extract(isodow from v.ocurrido_en at time zone v_tz)::int as dia,
        extract(hour from v.ocurrido_en at time zone v_tz)::int as hora,
        count(*) as ventas,
        sum(v.total) as vendido
      from public.venta v
      where v.estado = 'cobrada'
        and (v.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
      group by 1, 2, 3
    ) h
  ), '[]'::json);
end;
$$;

revoke all on function public.reporte_ventas_por_hora(date, date) from public, anon;
grant execute on function public.reporte_ventas_por_hora(date, date) to authenticated, service_role;
