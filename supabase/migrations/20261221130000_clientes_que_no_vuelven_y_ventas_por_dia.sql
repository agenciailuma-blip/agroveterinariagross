-- ─────────────────────────────────────────────────────────────
-- Reportes: clientes que dejaron de venir y ventas por día (21/12)
--
-- Spec: docs/specs/2026-12-21 Clientes que dejaron de venir.md
-- Dos funciones nuevas, sólo de lectura. No cambia ninguna tabla ni
-- ninguna función que ya exista: para volver atrás alcanza con
-- `drop function` de las dos.
--
-- Se puede correr dos veces sin problema (create or replace). Corta si
-- no es la base de Gross (no existe `venta`).
-- ─────────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.venta') is null or to_regclass('public.cliente') is null then
    raise exception 'Esta no es la base de Gross: no se aplica nada.';
  end if;
end $$;

-- ─── Los clientes y cada cuánto vienen ───
--
-- Una fila por cliente con nombre (el «Consumidor final» genérico queda
-- afuera) que compró en dos días distintos o más. Dos tickets el mismo
-- día son una sola visita. La pantalla decide quién «dejó de venir»:
-- así el criterio se ajusta sin tocar la base.
create or replace function public.reporte_clientes_frecuencia()
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_tz constant text := 'America/Argentina/Buenos_Aires';
begin
  if not (app.tiene_permiso('reportes.ver') and app.tiene_permiso('clientes.ver')) then
    raise exception 'No tenés permiso para ver los reportes de clientes.';
  end if;

  return (
    with compras as (
      select v.cliente_id,
             (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date as dia,
             v.total
      from public.venta v
      where v.estado = 'cobrada' and v.cliente_id is not null
    ),
    visitas as (
      select cliente_id, dia, sum(total) as total
      from compras
      group by cliente_id, dia
    ),
    resumen as (
      select cliente_id,
             count(*) as visitas,
             min(dia) as primera,
             max(dia) as ultima,
             sum(total) as total
      from visitas
      group by cliente_id
      having count(*) >= 2
    )
    select json_build_object(
      'hoy', (now() at time zone v_tz)::date,
      'primera_venta', (
        select min((coalesce(cobrada_en, ocurrido_en) at time zone v_tz)::date)
        from public.venta where estado = 'cobrada'
      ),
      'clientes', coalesce((
        select json_agg(json_build_object(
          'cliente_id', r.cliente_id,
          'nombre',     c.nombre,
          'telefono',   c.telefono,
          'mayorista',  c.mayorista,
          'visitas',    r.visitas,
          'primera',    r.primera,
          'ultima',     r.ultima,
          'total',      round(r.total, 2)
        ))
        from resumen r
        join public.cliente c on c.id = r.cliente_id
        where c.eliminado_en is null
          and not (lower(trim(c.nombre)) = 'consumidor final'
                   and coalesce(regexp_replace(c.numero_documento, '[0\s.-]', '', 'g'), '') = '')
      ), '[]'::json)
    )
  );
end;
$$;

revoke all on function public.reporte_clientes_frecuencia() from public, anon;
grant execute on function public.reporte_clientes_frecuencia() to authenticated, service_role;
comment on function public.reporte_clientes_frecuencia() is
  'Cada cuánto compra cada cliente con nombre (Reportes → clientes que dejaron de venir). Sólo lectura. Pide reportes.ver y clientes.ver.';

-- ─── Las ventas día por día, para el gráfico ───
--
-- Mismas cuentas que `reporte_ventas`: ventas cobradas del día menos las
-- devoluciones hechas ese día (de ventas que siguen cobradas). Los días
-- sin ventas vienen en cero, para que el gráfico no salte días.
create or replace function public.reporte_ventas_por_dia(p_desde date, p_hasta date)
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
  if p_hasta - p_desde > 800 then
    raise exception 'El período es demasiado largo para verlo día por día.';
  end if;

  return (
    with dias as (
      select d::date as dia from generate_series(p_desde, p_hasta, interval '1 day') d
    ),
    ventas as (
      select (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date as dia,
             count(*) as ventas, sum(v.total) as vendido
      from public.venta v
      where v.estado = 'cobrada'
        and (coalesce(v.cobrada_en, v.ocurrido_en) at time zone v_tz)::date between p_desde and p_hasta
      group by 1
    ),
    devoluciones as (
      select (d.ocurrido_en at time zone v_tz)::date as dia, sum(d.total) as devuelto
      from public.devolucion d
      join public.venta v on v.id = d.venta_id
      where v.estado = 'cobrada'
        and (d.ocurrido_en at time zone v_tz)::date between p_desde and p_hasta
      group by 1
    )
    select coalesce(json_agg(json_build_object(
      'dia',    d.dia,
      'ventas', coalesce(v.ventas, 0),
      'neto',   round(coalesce(v.vendido, 0) - coalesce(x.devuelto, 0), 2)
    ) order by d.dia), '[]'::json)
    from dias d
    left join ventas v on v.dia = d.dia
    left join devoluciones x on x.dia = d.dia
  );
end;
$$;

revoke all on function public.reporte_ventas_por_dia(date, date) from public, anon;
grant execute on function public.reporte_ventas_por_dia(date, date) to authenticated, service_role;
comment on function public.reporte_ventas_por_dia(date, date) is
  'Ventas netas de cada día de un período (Reportes → Ventas, gráfico). Sólo lectura. Pide reportes.ver.';
