-- Lo más vendido por plata y la tienda online en «Por vendedor» (01/12).
--
-- No escribe nada: sólo lee, y termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló). Se corre después de la migración
-- 20261201150000, o junto con ella en el mismo envío.

do $$
declare
  m jsonb;
  a numeric;
  n integer;
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', (
    select u.auth_user_id from public.usuario u join public.rol r on r.id = u.rol_id
    where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1))::text, true);

  -- Al último momento de noviembre: un mes con ventas del local y de la web.
  m := public.metricas_de_venta('2026-11-30 23:59:00-03');

  select coalesce(sum((v->>'total')::numeric), 0), coalesce(sum((v->>'ventas')::integer), 0)
    into a, n from jsonb_array_elements(m->'por_vendedor') v;
  if a <> (m->'mes'->>'total')::numeric or n <> (m->'mes'->>'ventas')::integer then
    raise exception 'FALLA: por vendedor suma % en % ventas y el mes es %', a, n, m->'mes';
  end if;
  if not exists (select 1 from jsonb_array_elements(m->'por_vendedor') v where v->>'nombre' = 'Tienda online') then
    raise exception 'FALLA: no está la tienda online: %', m->'por_vendedor';
  end if;

  if exists (
    select 1 from (
      select (p->>'importe')::numeric as importe,
             lag((p->>'importe')::numeric) over (order by i) as anterior
      from jsonb_array_elements(m->'mas_vendidos') with ordinality as t(p, i)
    ) x where x.importe > x.anterior
  ) then
    raise exception 'FALLA: lo más vendido no va por importe: %', m->'mas_vendidos';
  end if;
  if exists (select 1 from jsonb_array_elements(m->'mas_vendidos') p where p->>'unidad' is null) then
    raise exception 'FALLA: falta la unidad: %', m->'mas_vendidos';
  end if;

  raise exception 'PRUEBA OK: por vendedor suma % (% ventas); lo más vendido: %', a, n, m->'mas_vendidos';
end;
$$;
