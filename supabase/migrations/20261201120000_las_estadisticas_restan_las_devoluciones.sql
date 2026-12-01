-- ═══════════════════════════════════════════════════════════════
-- LAS ESTADÍSTICAS RESTAN LAS DEVOLUCIONES (auditoría del 01/12)
--
-- · Inicio y Reportes → Resumen (`metricas_de_venta`) no restaban las
--   devoluciones parciales; Reportes → Ventas sí.
-- · Reportes → Ventas (`reporte_ventas`) daba por «sin factura» las
--   ventas juntadas en una sola factura.
-- · Mayorista (`mayorista_estadisticas`) no restaba las devoluciones de
--   unidades ni de productos, y restaba dos veces la plata de una venta
--   devuelta en parte y después anulada.
--
-- Sólo cambian estas tres funciones, que leen. Lo que devuelven tiene la
-- misma forma: las PC con la versión anterior siguen andando igual.
-- `create or replace` conserva los permisos de cada una.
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
      sum(x.cantidad) as cantidad,
      sum(x.importe)  as importe
    from (
      select l.codigo_producto as codigo, l.descripcion, l.cantidad, l.importe
      from public.venta_linea l
      join public.venta v on v.id = l.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and v.cobrada_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and v.cobrada_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      union all
      select l.codigo_producto, l.descripcion, -dl.cantidad, -dl.importe
      from public.devolucion_linea dl
      join public.devolucion d on d.id = dl.devolucion_id
      join public.venta_linea l on l.id = dl.venta_linea_id
      join public.venta v on v.id = d.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and d.ocurrido_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and d.ocurrido_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    ) x
    group by x.codigo, x.descripcion
    having sum(x.cantidad) > 0
    order by sum(x.cantidad) desc, sum(x.importe) desc
    limit 5
  ) t
),
por_vendedor as (
  select coalesce(jsonb_agg(t), '[]'::jsonb) as lista
  from (
    select
      u.nombre,
      sum(x.venta)::integer as ventas,
      sum(x.total) as total
    from (
      select v.vendedor_id, v.total, 1 as venta
      from public.venta v
      cross join ventana w
      where v.estado = 'cobrada'
        and v.cobrada_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and v.cobrada_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
      union all
      -- La devolución se le descuenta a quien hizo la venta.
      select v.vendedor_id, -d.total, 0
      from public.devolucion d
      join public.venta v on v.id = d.venta_id
      cross join ventana w
      where v.estado = 'cobrada'
        and d.ocurrido_en >= (w.primero_del_mes::timestamp at time zone 'America/Argentina/Buenos_Aires')
        and d.ocurrido_en <  ((w.hoy + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires')
    ) x
    join public.usuario u on u.id = x.vendedor_id
    group by u.nombre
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

create or replace function public.reporte_ventas(p_desde date, p_hasta date)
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
    with recursive raiz as (
      select c.id, c.nombre as raiz_nombre
      from public.categoria c
      where c.padre_id is null
      union all
      select c.id, r.raiz_nombre
      from public.categoria c
      join raiz r on c.padre_id = r.id
    ),
    -- Las ventas cobradas del período.
    del_periodo as (
      select v.id, v.total
      from public.venta v
      where v.estado = 'cobrada'
        and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
    ),
    -- Las devoluciones hechas en el período, de ventas que siguen cobradas.
    devoluciones as (
      select d.id, d.venta_id, d.total
      from public.devolucion d
      join public.venta v on v.id = d.venta_id
      where v.estado = 'cobrada'
        and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
    ),
    -- Toda venta que aparece por un lado o por el otro, con su canal.
    tocadas as (
      select x.venta_id,
        case
          when exists (select 1 from public.pedido_tienda t where t.venta_id = x.venta_id) then 'online'
          when exists (select 1 from public.pedido_mayorista pm where pm.venta_id = x.venta_id) then 'mayorista'
          else 'local'
        end as canal,
        -- La factura puede ser de esta venta sola o juntar varias.
        (exists (
           select 1 from public.comprobante c
           where c.venta_id = x.venta_id and c.estado in ('autorizado', 'contingencia', 'informado')
         ) or exists (
           select 1
           from public.comprobante_venta cv
           join public.comprobante c on c.id = cv.comprobante_id
           where cv.venta_id = x.venta_id and c.estado in ('autorizado', 'contingencia', 'informado')
         )) as facturado
      from (
        select id as venta_id from del_periodo
        union
        select venta_id from devoluciones
      ) x
    ),
    movimientos as (
      select l.venta_id, l.id as linea_id, l.cantidad, l.importe
      from public.venta_linea l
      join del_periodo dp on dp.id = l.venta_id
      union all
      select dv.venta_id, dl.venta_linea_id, -dl.cantidad, -dl.importe
      from public.devolucion_linea dl
      join devoluciones dv on dv.id = dl.devolucion_id
    ),
    lineas as (
      select
        l.producto_id,
        coalesce(p.codigo, l.codigo_producto) as codigo,
        coalesce(p.nombre_interno, l.descripcion) as descripcion,
        r.raiz_nombre as categoria,
        p.rubro_arca_id,
        t.canal,
        t.facturado,
        sum(m.cantidad) as cantidad,
        sum(m.importe) as importe,
        -- Sin IVA, alícuota por alícuota: un promedio daría mal.
        sum(case when l.condicion_iva = 'gravado' and a.porcentaje > 0
                 then m.importe / (1 + a.porcentaje / 100)
                 else m.importe end) as neto,
        nullif(p.costo, 0) as costo
      from movimientos m
      join public.venta_linea l on l.id = m.linea_id
      join tocadas t on t.venta_id = m.venta_id
      left join public.producto p on p.id = l.producto_id
      left join raiz r on r.id = p.categoria_id
      left join public.alicuota_iva a on a.id = l.alicuota_iva_id
      group by l.producto_id, coalesce(p.codigo, l.codigo_producto),
               coalesce(p.nombre_interno, l.descripcion), r.raiz_nombre,
               p.rubro_arca_id, t.canal, t.facturado, p.costo
    ),
    canales as (
      select t.canal,
        count(dp.id) as ventas,
        coalesce(sum(dp.total), 0) as vendido,
        coalesce((select sum(dv.total) from devoluciones dv
                  join tocadas t2 on t2.venta_id = dv.venta_id
                  where t2.canal = t.canal), 0) as devuelto
      from tocadas t
      left join del_periodo dp on dp.id = t.venta_id
      group by t.canal
    )
    select json_build_object(
      'lineas', coalesce((
        select json_agg(json_build_object(
          'producto_id',   producto_id,
          'codigo',        codigo,
          'descripcion',   descripcion,
          'categoria',     categoria,
          'rubro_arca_id', rubro_arca_id,
          'canal',         canal,
          'facturado',     facturado,
          'cantidad',      cantidad,
          'importe',       round(importe, 2),
          'neto',          round(neto, 2),
          'costo',         costo
        ))
        from lineas
        where cantidad <> 0 or importe <> 0
      ), '[]'::json),
      'canales', coalesce((
        select json_agg(json_build_object(
          'canal', canal, 'ventas', ventas, 'vendido', vendido, 'devuelto', devuelto))
        from canales
      ), '[]'::json),
      'rubros', coalesce((
        select json_agg(json_build_object('id', ra.id, 'descripcion', ra.descripcion) order by ra.orden)
        from public.rubro_arca ra
      ), '[]'::json)
    )
  );
end;
$$;

create or replace function public.mayorista_estadisticas(p_desde date, p_hasta date)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Argentina/Buenos_Aires';
begin
  if not (app.tiene_permiso('mayorista.atender') or app.tiene_permiso('reportes.ver')) then
    raise exception 'No tenés permiso para ver las estadísticas del mayorista.';
  end if;
  if p_desde is null or p_hasta is null or p_desde > p_hasta then
    raise exception 'El período no se entiende.';
  end if;

  return json_build_object(
    'clientes', coalesce((
      with may as (
        select c.id, c.nombre, c.nombre_fantasia, c.localidad, c.ruta, c.zona
        from public.cliente c
        where c.mayorista and c.eliminado_en is null
      ),
      ventas as (
        select v.cliente_id, sum(v.total) as vendido, count(*) as ventas
        from public.venta v
        join may on may.id = v.cliente_id
        where v.estado = 'cobrada'
          and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
        group by v.cliente_id
      ),
      devuelto as (
        select v.cliente_id, sum(d.total) as devuelto
        from public.devolucion d
        join public.venta v on v.id = d.venta_id
        join may on may.id = v.cliente_id
        -- Si la venta después se anuló, ya no suma: restarla sería doble.
        where v.estado = 'cobrada'
          and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
        group by v.cliente_id
      ),
      unidades as (
        select x.cliente_id, sum(x.cantidad) as unidades
        from (
          select v.cliente_id, l.cantidad
          from public.venta v
          join public.venta_linea l on l.venta_id = v.id
          where v.estado = 'cobrada' and l.producto_id is not null
            and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
          union all
          select v.cliente_id, -dl.cantidad
          from public.devolucion_linea dl
          join public.devolucion d on d.id = dl.devolucion_id
          join public.venta v on v.id = d.venta_id
          join public.venta_linea l on l.id = dl.venta_linea_id
          where v.estado = 'cobrada' and l.producto_id is not null
            and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
        ) x
        join may on may.id = x.cliente_id
        group by x.cliente_id
      ),
      pedidos as (
        select pm.cliente_id, count(*) as pedidos
        from public.pedido_mayorista pm
        join may on may.id = pm.cliente_id
        where pm.estado <> 'cancelado'
          and (pm.recibido_en at time zone v_tz)::date between p_desde and p_hasta
        group by pm.cliente_id
      ),
      ultimo as (
        select distinct on (pm.cliente_id) pm.cliente_id, pm.recibido_en, pm.numero
        from public.pedido_mayorista pm
        join may on may.id = pm.cliente_id
        where pm.estado <> 'cancelado'
        order by pm.cliente_id, pm.recibido_en desc
      ),
      -- Lo cargado a la cuenta y cuánto queda de cada cargo: lo pagado va a lo más viejo.
      cargos as (
        select m.cliente_id, m.importe, m.ocurrido_en,
               sum(m.importe) over (partition by m.cliente_id order by m.vencimiento, m.creado_en
                                    rows between unbounded preceding and current row) as acumulado
        from public.movimiento_cuenta_corriente m
        join may on may.id = m.cliente_id
        where m.importe > 0 and m.vencimiento is not null
      ),
      pagado as (
        select m.cliente_id, -sum(m.importe) as total
        from public.movimiento_cuenta_corriente m
        join may on may.id = m.cliente_id
        where m.importe < 0
        group by m.cliente_id
      ),
      cuenta as (
        select c.cliente_id,
               sum(c.importe) as cargado,
               sum(greatest(0, least(c.importe, c.acumulado - coalesce(p.total, 0)))) as pendiente
        from cargos c
        left join pagado p on p.cliente_id = c.cliente_id
        where (c.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
        group by c.cliente_id
      )
      select json_agg(json_build_object(
               'cliente_id', may.id, 'nombre', may.nombre, 'nombre_fantasia', may.nombre_fantasia,
               'localidad', may.localidad, 'ruta', may.ruta, 'zona', may.zona,
               'vendido', coalesce(ve.vendido, 0) - coalesce(de.devuelto, 0),
               'ventas', coalesce(ve.ventas, 0),
               'unidades', coalesce(un.unidades, 0),
               'pedidos', coalesce(pe.pedidos, 0),
               'cargado', coalesce(cu.cargado, 0),
               'pendiente', coalesce(cu.pendiente, 0),
               'saldo', coalesce(d.saldo, 0),
               'vencido', coalesce(d.vencido_30 + d.vencido_60 + d.vencido_mas_60, 0),
               'vencido_desde', d.vencimiento_mas_antiguo,
               'ultimo_pedido_en', ul.recibido_en,
               'ultimo_pedido_numero', ul.numero)
             order by may.nombre)
      from may
      left join ventas ve on ve.cliente_id = may.id
      left join devuelto de on de.cliente_id = may.id
      left join unidades un on un.cliente_id = may.id
      left join pedidos pe on pe.cliente_id = may.id
      left join ultimo ul on ul.cliente_id = may.id
      left join cuenta cu on cu.cliente_id = may.id
      left join public.vista_deuda_antiguedad d on d.cliente_id = may.id
    ), '[]'::json),

    -- Lo vendido de cada producto a cada cliente: la pantalla arma «lo más vendido» del corte elegido.
    'productos', coalesce((
      select json_agg(json_build_object(
               'cliente_id', x.cliente_id, 'producto_id', x.producto_id,
               'codigo', x.codigo, 'nombre', x.nombre,
               'unidades', x.unidades, 'vendido', x.vendido))
      from (
        select m.cliente_id, m.producto_id, p.codigo, p.nombre_interno as nombre,
               sum(m.cantidad) as unidades, sum(m.importe) as vendido
        from (
          select v.cliente_id, l.producto_id, l.cantidad, l.importe
          from public.venta v
          join public.venta_linea l on l.venta_id = v.id
          where v.estado = 'cobrada'
            and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
          union all
          select v.cliente_id, l.producto_id, -dl.cantidad, -dl.importe
          from public.devolucion_linea dl
          join public.devolucion d on d.id = dl.devolucion_id
          join public.venta v on v.id = d.venta_id
          join public.venta_linea l on l.id = dl.venta_linea_id
          where v.estado = 'cobrada'
            and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
        ) m
        join public.cliente c on c.id = m.cliente_id and c.mayorista and c.eliminado_en is null
        join public.producto p on p.id = m.producto_id
        group by m.cliente_id, m.producto_id, p.codigo, p.nombre_interno
        having sum(m.cantidad) <> 0 or sum(m.importe) <> 0
      ) x
    ), '[]'::json)
  );
end;
$$;
