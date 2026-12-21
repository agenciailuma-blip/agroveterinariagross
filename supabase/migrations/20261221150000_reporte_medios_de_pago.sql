-- Cómo pagan (pedido del 21/12): cuánto entró por cada medio de pago en un
-- período, para Reportes → Ventas. Sólo lectura.
--
-- · Ventas: los pagos de las ventas cobradas del período (la misma fecha que
--   usa reporte_ventas: cuando se cobró). Un pago a cuenta corriente es lo
--   que se vendió fiado, no plata que entró.
-- · Cobros con recibo: lo que entró por recibos no anulados del período
--   (en general, cobros de cuenta corriente), por medio.
-- · Lo devuelto va aparte y en total: la devolución no guarda con qué medio
--   se devolvió.
--
-- Volver atrás: drop function public.reporte_medios_de_pago(date, date).

create or replace function public.reporte_medios_de_pago(p_desde date, p_hasta date)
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

  return (
    with cobradas as (
      select v.id
      from public.venta v
      where v.estado = 'cobrada'
        and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
    ),
    en_ventas as (
      select vp.medio_pago_id,
             count(distinct vp.venta_id) as ventas,
             sum(vp.importe) as importe,
             count(*) filter (where vp.cuotas > 1) as en_cuotas,
             coalesce(sum(vp.importe) filter (where vp.cuotas > 1), 0) as importe_en_cuotas
      from public.venta_pago vp
      join cobradas c on c.id = vp.venta_id
      group by vp.medio_pago_id
    ),
    en_recibos as (
      select rp.medio_pago_id,
             count(distinct rp.recibo_id) as recibos,
             sum(rp.importe) as importe
      from public.recibo_pago rp
      join public.recibo r on r.id = rp.recibo_id
      where r.anulado_en is null
        and r.fecha between p_desde and p_hasta
      group by rp.medio_pago_id
    )
    select json_build_object(
      'medios', coalesce((
        select json_agg(json_build_object(
          'id',                m.id,
          'nombre',            m.nombre,
          'tipo',              m.tipo,
          'ventas',            coalesce(ev.ventas, 0),
          'importe',           round(coalesce(ev.importe, 0), 2),
          'en_cuotas',         coalesce(ev.en_cuotas, 0),
          'importe_en_cuotas', round(coalesce(ev.importe_en_cuotas, 0), 2),
          'recibos',           coalesce(er.recibos, 0),
          'cobrado',           round(coalesce(er.importe, 0), 2)
        ) order by m.orden, m.nombre)
        from public.medio_pago m
        left join en_ventas ev on ev.medio_pago_id = m.id
        left join en_recibos er on er.medio_pago_id = m.id
        where ev.medio_pago_id is not null or er.medio_pago_id is not null
      ), '[]'::json),
      'devuelto', (
        select round(coalesce(sum(d.total), 0), 2)
        from public.devolucion d
        join public.venta v on v.id = d.venta_id
        where v.estado = 'cobrada'
          and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
      )
    )
  );
end;
$$;

revoke all on function public.reporte_medios_de_pago(date, date) from public, anon;
grant execute on function public.reporte_medios_de_pago(date, date) to authenticated, service_role;
