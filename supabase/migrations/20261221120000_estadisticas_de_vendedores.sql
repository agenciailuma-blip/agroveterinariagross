-- ═══════════════════════════════════════════════════════════════════
--  Estadísticas del equipo: los vendedores (pedido del 21/12)
--  Spec: docs/specs/2026-12-21 Estadísticas del equipo - vendedores.md
--
--  Una sola función de sólo lectura. No cambia ninguna tabla.
--
--  Quién la ve: quien tiene «Ver reportes» Y «Ver todas las ventas»
--  (decidido con el usuario: un vendedor no ve los números de sus
--  compañeros).
--
--  Las cuentas cuentan como en el resto de Reportes:
--  · una venta cobrada entra por el día en que se cobró;
--  · una devolución resta el día en que se hizo, y se le cuenta al
--    vendedor de la venta devuelta;
--  · las anuladas y las que quedaron en borrador entran por el día en
--    que se cargaron.
-- ═══════════════════════════════════════════════════════════════════

create or replace function public.reporte_equipo_vendedores(p_desde date, p_hasta date)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Argentina/Buenos_Aires';
begin
  if not (app.tiene_permiso('reportes.ver') and app.tiene_permiso('ventas.ver_todas')) then
    raise exception 'No tenés permiso para ver las estadísticas del equipo.';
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
    -- Las ventas cobradas del período, con el momento en que se cargaron.
    cobradas as (
      select v.id, v.vendedor_id, v.cliente_id, v.total,
             (v.ocurrido_en at time zone v_tz) as cargada,
             (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date as dia
      from public.venta v
      where v.estado = 'cobrada'
        and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
    ),
    devoluciones as (
      select d.id, d.venta_id, v.vendedor_id, d.total,
             (d.ocurrido_en at time zone v_tz)::date as dia
      from public.devolucion d
      join public.venta v on v.id = d.venta_id
      where v.estado = 'cobrada'
        and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
    ),
    otras as (
      select v.vendedor_id, v.estado, v.total
      from public.venta v
      where v.estado in ('anulada', 'borrador')
        and (v.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
    ),
    -- Lo que se vendió a cuenta corriente, venta por venta.
    a_cuenta as (
      select vp.venta_id, sum(vp.importe) as importe
      from public.venta_pago vp
      join public.medio_pago mp on mp.id = vp.medio_pago_id
      join cobradas c on c.id = vp.venta_id
      where mp.tipo = 'cuenta_corriente'
      group by vp.venta_id
    ),
    renglones as (
      select l.venta_id, count(*) as cuantos
      from public.venta_linea l
      join cobradas c on c.id = l.venta_id
      group by l.venta_id
    ),
    -- Renglón por renglón, con lo devuelto restado (para categorías,
    -- productos y margen).
    movimientos as (
      select c.vendedor_id, l.id as linea_id, l.cantidad, l.importe
      from public.venta_linea l
      join cobradas c on c.id = l.venta_id
      union all
      select dv.vendedor_id, dl.venta_linea_id, -dl.cantidad, -dl.importe
      from public.devolucion_linea dl
      join devoluciones dv on dv.id = dl.devolucion_id
    ),
    lineas as (
      select m.vendedor_id,
             l.producto_id,
             coalesce(p.nombre_interno, l.descripcion) as descripcion,
             r.raiz_nombre as categoria,
             sum(m.cantidad) as cantidad,
             sum(m.importe) as importe,
             nullif(p.costo, 0) as costo
      from movimientos m
      join public.venta_linea l on l.id = m.linea_id
      left join public.producto p on p.id = l.producto_id
      left join raiz r on r.id = p.categoria_id
      group by m.vendedor_id, l.producto_id, coalesce(p.nombre_interno, l.descripcion),
               r.raiz_nombre, p.costo
    ),
    -- Los renglones en que una persona cambió el precio de la lista.
    -- Se compara el precio ACORDADO (a nivel contado) con el de la lista:
    -- el que se cobra además lleva el recargo o descuento de la forma de
    -- pago, y eso no lo decide nadie (migración 20260813160000).
    -- Se le cuenta al vendedor de la venta; si lo cambió otra persona
    -- (la caja al editar la venta), se dice quién.
    cambiados as (
      select c.vendedor_id, c.id as venta_id, v.codigo as venta, c.dia,
             coalesce(p.nombre_interno, l.descripcion) as descripcion,
             l.cantidad, l.precio_original, l.precio_acordado,
             l.motivo_modificacion as motivo,
             case when l.modificado_por is distinct from c.vendedor_id then um.nombre end as cambiado_por,
             (l.precio_original - l.precio_acordado) * l.cantidad as diferencia
      from public.venta_linea l
      join cobradas c on c.id = l.venta_id
      join public.venta v on v.id = c.id
      left join public.producto p on p.id = l.producto_id
      left join public.usuario um on um.id = l.modificado_por
      where l.precio_original is not null
        and l.precio_acordado <> l.precio_original
    ),
    -- Una fila por vendedor (las ventas sin vendedor, juntas en una).
    quienes as (
      select vendedor_id from cobradas
      union select vendedor_id from devoluciones
      union select vendedor_id from otras
    ),
    resumen as (
      select q.vendedor_id,
        (select count(*) from cobradas c where c.vendedor_id is not distinct from q.vendedor_id) as ventas,
        (select coalesce(sum(c.total), 0) from cobradas c where c.vendedor_id is not distinct from q.vendedor_id) as cobrado,
        (select coalesce(sum(d.total), 0) from devoluciones d where d.vendedor_id is not distinct from q.vendedor_id) as devuelto,
        (select count(*) from devoluciones d where d.vendedor_id is not distinct from q.vendedor_id) as devoluciones,
        (select coalesce(sum(r.cuantos), 0) from renglones r join cobradas c on c.id = r.venta_id
          where c.vendedor_id is not distinct from q.vendedor_id) as renglones,
        (select count(distinct c.dia) from cobradas c where c.vendedor_id is not distinct from q.vendedor_id) as dias,
        (select count(distinct c.cliente_id) from cobradas c
          join public.cliente cl on cl.id = c.cliente_id
          where c.vendedor_id is not distinct from q.vendedor_id and cl.codigo <> 'CF') as clientes,
        (select count(*) from cobradas c
          join public.cliente cl on cl.id = c.cliente_id
          where c.vendedor_id is not distinct from q.vendedor_id and cl.codigo <> 'CF') as ventas_con_cliente,
        (select coalesce(sum(a.importe), 0) from a_cuenta a join cobradas c on c.id = a.venta_id
          where c.vendedor_id is not distinct from q.vendedor_id) as a_cuenta,
        (select count(*) from otras o where o.estado = 'anulada' and o.vendedor_id is not distinct from q.vendedor_id) as anuladas,
        (select coalesce(sum(o.total), 0) from otras o where o.estado = 'anulada' and o.vendedor_id is not distinct from q.vendedor_id) as anulado,
        (select count(*) from otras o where o.estado = 'borrador' and o.vendedor_id is not distinct from q.vendedor_id) as borradores,
        (select coalesce(sum(o.total), 0) from otras o where o.estado = 'borrador' and o.vendedor_id is not distinct from q.vendedor_id) as en_borrador,
        (select coalesce(sum(l.importe), 0) from lineas l
          where l.vendedor_id is not distinct from q.vendedor_id and l.costo is not null) as con_costo,
        (select coalesce(sum(l.cantidad * l.costo), 0) from lineas l
          where l.vendedor_id is not distinct from q.vendedor_id and l.costo is not null) as costo,
        (select count(*) from cambiados k where k.vendedor_id is not distinct from q.vendedor_id and k.diferencia > 0) as rebajas,
        (select coalesce(sum(k.diferencia), 0) from cambiados k where k.vendedor_id is not distinct from q.vendedor_id and k.diferencia > 0) as rebajado,
        (select count(*) from cambiados k where k.vendedor_id is not distinct from q.vendedor_id and k.diferencia < 0) as subas
      from quienes q
    )
    select json_build_object(
      'vendedores', coalesce((
        select json_agg(json_build_object(
          'id',                 r.vendedor_id,
          'nombre',             u.nombre,
          'rol',                ro.nombre,
          -- Las cuentas de una PC compartida («Mostrador 1 y 2», «Caja 1»):
          -- entran a la app con usuario y contraseña y no venden con PIN.
          'compartida',         r.vendedor_id is not null
                                  and u.auth_user_id is not null
                                  and not u.opera_con_pin
                                  and ro.nombre = 'Vendedor',
          'ventas',             r.ventas,
          'cobrado',            round(r.cobrado, 2),
          'devuelto',           round(r.devuelto, 2),
          'devoluciones',       r.devoluciones,
          'renglones',          r.renglones,
          'dias',               r.dias,
          'clientes',           r.clientes,
          'ventas_con_cliente', r.ventas_con_cliente,
          'a_cuenta',           round(r.a_cuenta, 2),
          'anuladas',           r.anuladas,
          'anulado',            round(r.anulado, 2),
          'borradores',         r.borradores,
          'en_borrador',        round(r.en_borrador, 2),
          'con_costo',          round(r.con_costo, 2),
          'costo',              round(r.costo, 2),
          'rebajas',            r.rebajas,
          'rebajado',           round(r.rebajado, 2),
          'subas',              r.subas
        ))
        from resumen r
        left join public.usuario u on u.id = r.vendedor_id
        left join public.rol ro on ro.id = u.rol_id
      ), '[]'::json),

      -- Lo vendido por semana (lunes), lo cobrado menos lo devuelto.
      'semanas', coalesce((
        select json_agg(json_build_object('vendedor_id', s.vendedor_id, 'semana', s.semana, 'vendido', round(s.vendido, 2)))
        from (
          select x.vendedor_id, date_trunc('week', x.dia)::date as semana, sum(x.importe) as vendido
          from (
            select vendedor_id, dia, total as importe from cobradas
            union all
            select vendedor_id, dia, -total from devoluciones
          ) x
          group by 1, 2
        ) s
      ), '[]'::json),

      -- Cuándo vende: día de la semana (1 lunes … 7 domingo) y hora.
      'horas', coalesce((
        select json_agg(json_build_object('vendedor_id', h.vendedor_id, 'dia', h.dia, 'hora', h.hora, 'ventas', h.ventas))
        from (
          select vendedor_id, extract(isodow from cargada)::int as dia,
                 extract(hour from cargada)::int as hora, count(*) as ventas
          from cobradas
          group by 1, 2, 3
        ) h
      ), '[]'::json),

      'categorias', coalesce((
        select json_agg(json_build_object('vendedor_id', k.vendedor_id, 'categoria', k.categoria, 'importe', round(k.importe, 2)))
        from (
          select vendedor_id, categoria, sum(importe) as importe
          from lineas
          group by 1, 2
          having sum(importe) <> 0
        ) k
      ), '[]'::json),

      -- Los 10 productos que más vendió cada uno, por importe.
      'productos', coalesce((
        select json_agg(json_build_object('vendedor_id', p.vendedor_id, 'descripcion', p.descripcion,
                                          'cantidad', p.cantidad, 'importe', round(p.importe, 2)))
        from (
          select vendedor_id, descripcion, sum(cantidad) as cantidad, sum(importe) as importe,
                 row_number() over (partition by vendedor_id order by sum(importe) desc) as puesto
          from lineas
          group by vendedor_id, coalesce(producto_id::text, descripcion), descripcion
          having sum(importe) > 0
        ) p
        where p.puesto <= 10
      ), '[]'::json),

      'precios_cambiados', coalesce((
        select json_agg(json_build_object(
          'vendedor_id', k.vendedor_id, 'venta_id', k.venta_id, 'venta', k.venta, 'dia', k.dia,
          'descripcion', k.descripcion, 'cantidad', k.cantidad,
          'precio_lista', k.precio_original, 'precio_cobrado', k.precio_acordado,
          'motivo', k.motivo, 'cambiado_por', k.cambiado_por, 'diferencia', round(k.diferencia, 2)
        ) order by k.dia desc, k.venta)
        from cambiados k
      ), '[]'::json)
    )
  );
end;
$$;

revoke all on function public.reporte_equipo_vendedores(date, date) from public, anon;
grant execute on function public.reporte_equipo_vendedores(date, date) to authenticated, service_role;

comment on function public.reporte_equipo_vendedores(date, date) is
  'Estadísticas de cada vendedor en un período (Reportes → Equipo). Sólo lectura. Pide reportes.ver y ventas.ver_todas.';
