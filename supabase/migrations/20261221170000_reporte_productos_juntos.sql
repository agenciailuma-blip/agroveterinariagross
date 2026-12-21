-- Productos que se compran juntos (pedido del 21/12): los pares de productos
-- que aparecen en la misma venta, para Reportes → Ventas. Sólo lectura.
--
-- · Ventas cobradas del período, con la misma fecha que reporte_ventas
--   (cuando se cobró). Sin el mayorista: un pedido grande junta de todo y
--   taparía lo que hace el cliente del mostrador.
-- · Un producto cuenta una vez por venta, aunque tenga varios renglones.
-- · Sólo los pares que se vendieron juntos 3 veces o más y al menos el
--   doble de lo que daría la casualidad (juntos · ventas ≥ 2 · ventas_a ·
--   ventas_b): así los genéricos («Atención») que salen con todo no ocupan
--   lugar. De ésos, los 500 más frecuentes. La pantalla repite el filtro.
--
-- Volver atrás: drop function public.reporte_productos_juntos(date, date).

create or replace function public.reporte_productos_juntos(p_desde date, p_hasta date)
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
    with ventas as (
      select v.id
      from public.venta v
      where v.estado = 'cobrada'
        and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
        and not exists (select 1 from public.pedido_mayorista pm where pm.venta_id = v.id)
    ),
    productos as (
      select distinct l.venta_id, l.producto_id
      from public.venta_linea l
      join ventas x on x.id = l.venta_id
      where l.producto_id is not null
    ),
    cada as (
      select producto_id, count(*) as ventas
      from productos
      group by producto_id
    ),
    total as (
      select count(*) as n from ventas
    ),
    pares as (
      select x.a, x.b, x.juntos
      from (
        select a.producto_id as a, b.producto_id as b, count(*) as juntos
        from productos a
        join productos b on b.venta_id = a.venta_id and b.producto_id > a.producto_id
        group by 1, 2
        having count(*) >= 3
      ) x
      join cada ca on ca.producto_id = x.a
      join cada cb on cb.producto_id = x.b
      cross join total t
      where x.juntos * t.n >= 2 * ca.ventas * cb.ventas
      order by x.juntos desc, x.a, x.b
      limit 500
    )
    select json_build_object(
      'ventas', (select n from total),
      'pares', coalesce((
        select json_agg(json_build_object(
          'a_id', p.a, 'a_codigo', pa.codigo, 'a_nombre', pa.nombre_interno, 'ventas_a', ca.ventas,
          'b_id', p.b, 'b_codigo', pb.codigo, 'b_nombre', pb.nombre_interno, 'ventas_b', cb.ventas,
          'juntos', p.juntos
        ) order by p.juntos desc, p.a, p.b)
        from pares p
        join cada ca on ca.producto_id = p.a
        join cada cb on cb.producto_id = p.b
        join public.producto pa on pa.id = p.a
        join public.producto pb on pb.id = p.b
      ), '[]'::json)
    )
  );
end;
$$;

revoke all on function public.reporte_productos_juntos(date, date) from public, anon;
grant execute on function public.reporte_productos_juntos(date, date) to authenticated, service_role;
