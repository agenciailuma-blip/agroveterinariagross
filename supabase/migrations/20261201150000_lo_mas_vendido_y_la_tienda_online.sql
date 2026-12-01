-- ═══════════════════════════════════════════════════════════════
-- LO MÁS VENDIDO POR PLATA, Y LA TIENDA ONLINE EN «POR VENDEDOR»
-- (auditoría del 01/12, errores 5 y 6)
--
-- · «Lo más vendido del mes» ordenaba por cantidad mezclando kilos y
--   unidades. Ahora ordena por importe y devuelve la unidad.
-- · «Por vendedor» dejaba afuera las ventas web, que no tienen vendedor,
--   y no sumaba lo mismo que el mes.
--
-- Sólo cambia `metricas_de_venta`. Suma un dato (`unidad`) y no saca
-- ninguno: las PC con la versión anterior siguen andando.
-- ═══════════════════════════════════════════════════════════════

create or replace function public.metricas_de_venta(p_ahora timestamp with time zone default now())
returns jsonb
language sql
stable
set search_path to ''
as $function$
with ventana as (
  select
    (p_ahora at time zone 'America/Argentina/Buenos_Aires')::date as hoy,
    (p_ahora at time zone 'America/Argentina/Buenos_Aires')::date - 1 as ayer,
    (p_ahora at time zone 'America/Argentina/Buenos_Aires')::date - 6 as hace_una_semana,
    (p_ahora at time zone 'America/Argentina/Buenos_Aires')::date - 13 as hace_dos_semanas,
    (p_ahora at time zone 'America/Argentina/Buenos_Aires')::date - 7 as fin_semana_anterior,
    date_trunc('month', (p_ahora at time zone 'America/Argentina/Buenos_Aires'))::date
      as primero_del_mes,
    (date_trunc('month', (p_ahora at time zone 'America/Argentina/Buenos_Aires'))
      - interval '1 month')::date as primero_del_mes_anterior
),
tramo as (
  select
    w.*,
    /*
      Hasta qué día del mes anterior se cuenta.

      El `least` está por los días 29, 30 y 31: el 31 de marzo, sumarle
      treinta días al 1 de febrero cae en marzo, y el «mes anterior»
      terminaría incluyendo días del mes en curso. Cuando el mes anterior
      es más corto, se cuenta entero y no más.
    */
    least(
      w.primero_del_mes_anterior + (w.hoy - w.primero_del_mes),
      w.primero_del_mes - 1
    ) as fin_del_tramo_anterior
  from ventana w
),
/*
  Las ventas cobradas suman el día que se cobraron; las devoluciones
  parciales restan el día que se hicieron. Es el mismo criterio que
  Reportes → Ventas. Las de una venta después anulada no cuentan: esa
  venta ya salió entera.
*/
cobradas as (
  select
    v.total,
    (v.cobrada_en at time zone 'America/Argentina/Buenos_Aires')::date as dia,
    1 as venta
  from public.venta v, tramo w
  where v.estado = 'cobrada'
    and v.cobrada_en >= (least(w.primero_del_mes_anterior, w.hace_dos_semanas)::timestamp
                          at time zone 'America/Argentina/Buenos_Aires')
    and v.cobrada_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
  union all
  select
    -d.total,
    (d.ocurrido_en at time zone 'America/Argentina/Buenos_Aires')::date,
    0
  from public.devolucion d
  join public.venta v on v.id = d.venta_id
  cross join tramo w
  where v.estado = 'cobrada'
    and d.ocurrido_en >= (least(w.primero_del_mes_anterior, w.hace_dos_semanas)::timestamp
                           at time zone 'America/Argentina/Buenos_Aires')
    and d.ocurrido_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
),
totales as (
  select
    coalesce(sum(c.venta) filter (where c.dia = w.hoy), 0)::integer                    as ventas_hoy,
    coalesce(sum(c.total) filter (where c.dia = w.hoy), 0)              as total_hoy,
    coalesce(sum(c.venta) filter (where c.dia = w.ayer), 0)::integer                   as ventas_ayer,
    coalesce(sum(c.total) filter (where c.dia = w.ayer), 0)             as total_ayer,

    coalesce(sum(c.venta) filter (where c.dia >= w.hace_una_semana), 0)::integer       as ventas_semana,
    coalesce(sum(c.total) filter (where c.dia >= w.hace_una_semana), 0) as total_semana,
    coalesce(sum(c.venta) filter (where c.dia between w.hace_dos_semanas
                                      and w.fin_semana_anterior), 0)::integer
                                                                        as ventas_semana_anterior,
    coalesce(sum(c.total) filter (where c.dia between w.hace_dos_semanas
                                                 and w.fin_semana_anterior), 0)
                                                                        as total_semana_anterior,

    coalesce(sum(c.venta) filter (where c.dia >= w.primero_del_mes), 0)::integer       as ventas_mes,
    coalesce(sum(c.total) filter (where c.dia >= w.primero_del_mes), 0) as total_mes,
    coalesce(sum(c.venta) filter (where c.dia between w.primero_del_mes_anterior
                                      and w.fin_del_tramo_anterior), 0)::integer
                                                                        as ventas_mes_anterior,
    coalesce(sum(c.total) filter (where c.dia between w.primero_del_mes_anterior
                                                 and w.fin_del_tramo_anterior), 0)
                                                                        as total_mes_anterior
  from tramo w left join cobradas c on true
),
mas_vendidos as (
  select coalesce(jsonb_agg(t), '[]'::jsonb) as lista
  from (
    select
      x.codigo,
      x.descripcion,
      -- Para escribir «12 kg» y no «12 unid.». Sin permiso para ver
      -- productos llega vacía, y se muestra la cantidad sola.
      p.unidad_medida as unidad,
      sum(x.cantidad) as cantidad,
      sum(x.importe)  as importe
    from (
      select l.producto_id, l.codigo_producto as codigo, l.descripcion, l.cantidad, l.importe
      from public.venta_linea l
      join public.venta v on v.id = l.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and v.cobrada_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and v.cobrada_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      union all
      select l.producto_id, l.codigo_producto, l.descripcion, -dl.cantidad, -dl.importe
      from public.devolucion_linea dl
      join public.devolucion d on d.id = dl.devolucion_id
      join public.venta_linea l on l.id = dl.venta_linea_id
      join public.venta v on v.id = d.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and d.ocurrido_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and d.ocurrido_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    ) x
    left join public.producto p on p.id = x.producto_id
    group by x.codigo, x.descripcion, p.unidad_medida
    having sum(x.cantidad) > 0
    -- Por plata: por cantidad, los kilos sueltos tapaban a las unidades.
    order by sum(x.importe) desc, sum(x.cantidad) desc
    limit 5
  ) t
),
por_vendedor as (
  select coalesce(jsonb_agg(t), '[]'::jsonb) as lista
  from (
    select
      -- Las de la web no tienen vendedor: sin su fila, la lista no suma el mes.
      coalesce(u.nombre,
               case when exists (select 1 from public.pedido_tienda t where t.venta_id = x.venta_id)
                    then 'Tienda online' else 'Sin vendedor' end) as nombre,
      sum(x.venta)::integer as ventas,
      sum(x.total) as total
    from (
      select v.id as venta_id, v.vendedor_id, v.total, 1 as venta
      from public.venta v
      cross join ventana w
      where v.estado = 'cobrada'
        and v.cobrada_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and v.cobrada_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      union all
      -- La devolución se le descuenta a quien hizo la venta.
      select v.id, v.vendedor_id, -d.total, 0
      from public.devolucion d
      join public.venta v on v.id = d.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and d.ocurrido_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and d.ocurrido_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    ) x
    left join public.usuario u on u.id = x.vendedor_id
    group by 1
    order by sum(x.total) desc
  ) t
)
select jsonb_build_object(
  'alcance',       case when app.tiene_permiso('ventas.ver_todas') then 'todo' else 'propio' end,
  'primero_del_mes', w.primero_del_mes,
  'hoy',           jsonb_build_object('ventas', t.ventas_hoy,    'total', t.total_hoy),
  'semana',        jsonb_build_object('ventas', t.ventas_semana, 'total', t.total_semana),
  'mes',           jsonb_build_object('ventas', t.ventas_mes,    'total', t.total_mes),
  'hoy_anterior',    jsonb_build_object('ventas', t.ventas_ayer,
                                        'total', t.total_ayer),
  'semana_anterior', jsonb_build_object('ventas', t.ventas_semana_anterior,
                                        'total', t.total_semana_anterior),
  'mes_anterior',    jsonb_build_object('ventas', t.ventas_mes_anterior,
                                        'total', t.total_mes_anterior),
  -- Contra qué se comparó el mes, para poder escribirlo en la pantalla:
  -- «−12%» sin decir contra qué doce días no se puede discutir con nadie.
  'tramo_del_mes_anterior', jsonb_build_object(
                              'desde', w.primero_del_mes_anterior,
                              'hasta', w.fin_del_tramo_anterior),
  'mas_vendidos',  mv.lista,
  'por_vendedor',  case when app.tiene_permiso('ventas.ver_todas') then pv.lista else '[]'::jsonb end
)
from tramo w, totales t, mas_vendidos mv, por_vendedor pv;
$function$;
