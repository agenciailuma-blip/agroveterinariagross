-- Los reportes separados (22/12): veterinaria + mayorista = lo de siempre.
--
-- Sólo lee. Termina siempre con un error que dice el resultado («PRUEBA OK»
-- o qué falló). Se corre después de la migración 20261222180000, o junto con
-- ella en el mismo envío para probarla antes de aplicarla (el error del
-- final deshace todo).

do $$
declare
  d date := date '2026-11-25';
  h date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  s record;
  a numeric; b numeric; c numeric; e numeric;
  t timestamptz;
  ms text := '';
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', (
    select u.auth_user_id from public.usuario u join public.rol r on r.id = u.rol_id
    where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1))::text, true);

  for s in select * from (values
    ('día: plata',     'select sum((x->>''neto'')::numeric) from json_array_elements(public.reporte_ventas_por_dia($1,$2,$3)) x'),
    ('día: ventas',    'select sum((x->>''ventas'')::numeric) from json_array_elements(public.reporte_ventas_por_dia($1,$2,$3)) x'),
    ('medios: ventas', 'select sum((x->>''importe'')::numeric) from json_array_elements(public.reporte_medios_de_pago($1,$2,$3)->''medios'') x'),
    ('medios: recibos','select sum((x->>''cobrado'')::numeric) from json_array_elements(public.reporte_medios_de_pago($1,$2,$3)->''medios'') x'),
    ('medios: devuelto','select (public.reporte_medios_de_pago($1,$2,$3)->>''devuelto'')::numeric'),
    ('equipo: ventas', 'select sum((x->>''ventas'')::numeric) from json_array_elements(public.reporte_equipo_vendedores($1,$2,$3)->''vendedores'') x'),
    ('equipo: cobrado','select sum((x->>''cobrado'')::numeric) from json_array_elements(public.reporte_equipo_vendedores($1,$2,$3)->''vendedores'') x'),
    ('equipo: anulado','select sum((x->>''anulado'')::numeric) from json_array_elements(public.reporte_equipo_vendedores($1,$2,$3)->''vendedores'') x'),
    ('métricas: mes',  'select (public.metricas_de_venta(now(), $3)->''mes''->>''total'')::numeric + 0 * ($2 - $1)'),
    ('métricas: ventas','select (public.metricas_de_venta(now(), $3)->''mes''->>''ventas'')::numeric + 0 * ($2 - $1)')
  ) as x(que, q) loop
    t := clock_timestamp();
    execute s.q into a using d, h, null::text;
    execute s.q into b using d, h, 'veterinaria';
    execute s.q into c using d, h, 'mayorista';
    execute s.q into e using d, h, 'cualquiera';
    ms := ms || format(E'\n%s: %s = %s + %s (%s ms)', s.que, a, b, c, round(extract(epoch from clock_timestamp() - t) * 1000));
    if abs(coalesce(a, 0) - coalesce(b, 0) - coalesce(c, 0)) > 0.05 then
      raise exception 'FALLA en %: % no es % + %', s.que, a, b, c;
    end if;
    if coalesce(e, 0) <> 0 then
      raise exception 'FALLA en %: una parte que no existe devolvió %', s.que, e;
    end if;
  end loop;

  -- Contra reporte_ventas, que separa por canal.
  select sum((x->>'vendido')::numeric - (x->>'devuelto')::numeric) into a
    from json_array_elements(public.reporte_ventas(d, h)->'canales') x where x->>'canal' = 'mayorista';
  select sum((x->>'neto')::numeric) into b from json_array_elements(public.reporte_ventas_por_dia(d, h, 'mayorista')) x;
  if abs(a - b) > 0.05 then raise exception 'FALLA: el canal mayorista da % y el día por día %', a, b; end if;

  -- Como llaman las PC con la versión anterior.
  if (public.metricas_de_venta()->'mes') is null then raise exception 'FALLA: metricas_de_venta() sin parámetros'; end if;
  if public.reporte_productos_juntos(p_desde => d, p_hasta => h)::text
     <> public.reporte_productos_juntos(d, h, 'veterinaria')::text then
    raise exception 'FALLA: «se compran juntos» sin parámetro cambió';
  end if;
  if public.reporte_productos_juntos(d, h, 'mayorista')::text
     = public.reporte_productos_juntos(d, h, 'veterinaria')::text then
    raise exception 'FALLA: «se compran juntos» del mayorista da lo mismo que la veterinaria';
  end if;

  select count(*) into a from json_array_elements(public.reporte_clientes_frecuencia()->'clientes') x;
  select count(*) into b from json_array_elements(public.reporte_clientes_frecuencia('veterinaria')->'clientes') x;
  select count(*) into c from json_array_elements(public.reporte_clientes_frecuencia('mayorista')->'clientes') x;
  ms := ms || format(E'\nclientes: %s / %s / %s', a, b, c);
  if b = 0 or c = 0 or b > a or c > a then raise exception 'FALLA en los clientes: % / % / %', a, b, c; end if;

  if has_function_privilege('anon', 'public.reporte_equipo_vendedores(date,date,text)', 'execute')
     or has_function_privilege('anon', 'public.metricas_de_venta(timestamptz,text)', 'execute')
     or has_function_privilege('anon', 'app.venta_es_de(uuid,text)', 'execute') then
    raise exception 'FALLA: sin sesión se puede llamar';
  end if;

  raise exception 'PRUEBA OK%', ms;
end $$;
