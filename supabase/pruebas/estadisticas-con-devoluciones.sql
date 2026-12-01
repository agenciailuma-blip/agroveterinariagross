-- Las estadísticas restan las devoluciones (01/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre después
-- de la migración 20261201120000, o junto con ella en el mismo envío
-- para probarla antes de aplicarla.
--
-- Toma una venta mayorista real sin factura, le devuelve una unidad,
-- mira los tres informes, la anula y vuelve a mirar. Después junta otra
-- venta a una factura y mira que cuente como facturada.

do $$
declare
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
  v_desde date := date '2026-11-01';
  v_venta public.venta;
  v_linea public.venta_linea;
  v_dev numeric;
  v_dev_id uuid;
  v_otra record;
  v_factura uuid;
  m0 jsonb; m1 jsonb;
  r0 jsonb; r1 jsonb; r2 jsonb;
  e0 jsonb; e1 jsonb; e2 jsonb;
  v_k text;

  -- Lo vendido menos lo devuelto, de todos los canales.
  c_neto constant text := 'select coalesce(sum((c->>''vendido'')::numeric - (c->>''devuelto'')::numeric), 0) from jsonb_array_elements($1->''canales'') c';
  c_cant constant text := 'select coalesce(sum((l->>''cantidad'')::numeric), 0) from jsonb_array_elements($1->''lineas'') l';
  c_fact constant text := 'select coalesce(sum((l->>''importe'')::numeric), 0) from jsonb_array_elements($1->''lineas'') l where (l->>''facturado'')::boolean';
  c_cli  constant text := 'select (c->>$3)::numeric from jsonb_array_elements($1->''clientes'') c where c->>''cliente_id'' = $2';
  c_prod constant text := 'select coalesce(sum((p->>$4)::numeric), 0) from jsonb_array_elements($1->''productos'') p where p->>''cliente_id'' = $2 and p->>''producto_id'' = $3';
  a numeric; b numeric;
begin
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', (
    select u.auth_user_id from public.usuario u join public.rol r on r.id = u.rol_id
    where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1))::text, true);

  select v.* into v_venta
  from public.venta v
  join public.cliente c on c.id = v.cliente_id and c.mayorista and c.eliminado_en is null
  where v.estado = 'cobrada' and v.documentacion = 'no_fiscal'
    and not exists (select 1 from public.comprobante k where k.venta_id = v.id)
    and exists (select 1 from public.venta_linea l where l.venta_id = v.id and l.producto_id is not null and l.cantidad >= 2)
  order by v.cobrada_en desc limit 1;
  if v_venta.id is null then raise exception 'FALLA: no hay venta mayorista para probar'; end if;

  select * into v_linea from public.venta_linea l
  where l.venta_id = v_venta.id and l.producto_id is not null and l.cantidad >= 2
  order by l.importe desc limit 1;

  m0 := public.metricas_de_venta();
  r0 := public.reporte_ventas(v_desde, v_hoy)::jsonb;
  e0 := public.mayorista_estadisticas(v_desde, v_hoy)::jsonb;

  v_dev_id := public.devolver_lineas_de_venta(v_venta.id,
    jsonb_build_array(jsonb_build_object('venta_linea_id', v_linea.id, 'cantidad', 1)), 'Prueba');
  select total into v_dev from public.devolucion where id = v_dev_id;

  m1 := public.metricas_de_venta();
  r1 := public.reporte_ventas(v_desde, v_hoy)::jsonb;
  e1 := public.mayorista_estadisticas(v_desde, v_hoy)::jsonb;

  foreach v_k in array array['hoy', 'semana', 'mes'] loop
    if (m0->v_k->>'total')::numeric - (m1->v_k->>'total')::numeric <> v_dev
       or m0->v_k->>'ventas' <> m1->v_k->>'ventas' then
      raise exception 'FALLA: % pasó de % a % con una devolución de %', v_k, m0->v_k, m1->v_k, v_dev;
    end if;
  end loop;

  execute c_neto into a using r0; execute c_neto into b using r1;
  if a - b <> v_dev then raise exception 'FALLA: reporte_ventas restó %', a - b; end if;
  execute c_cant into a using r0; execute c_cant into b using r1;
  if a - b <> 1 then raise exception 'FALLA: reporte_ventas restó % unidades', a - b; end if;

  foreach v_k in array array['vendido', 'unidades'] loop
    execute c_cli into a using e0, v_venta.cliente_id::text, v_k;
    execute c_cli into b using e1, v_venta.cliente_id::text, v_k;
    if a - b <> (case v_k when 'vendido' then v_dev else 1 end) then
      raise exception 'FALLA: mayorista restó % de % del cliente', a - b, v_k;
    end if;
    execute c_prod into a using e0, v_venta.cliente_id::text, v_linea.producto_id::text, v_k;
    execute c_prod into b using e1, v_venta.cliente_id::text, v_linea.producto_id::text, v_k;
    if a - b <> (case v_k when 'vendido' then v_dev else 1 end) then
      raise exception 'FALLA: mayorista restó % de % del producto', a - b, v_k;
    end if;
  end loop;

  -- Anulada después de devolver en parte: sale la venta entera, una sola vez.
  perform public.anular_venta(v_venta.id, 'Prueba');
  e2 := public.mayorista_estadisticas(v_desde, v_hoy)::jsonb;
  execute c_cli into a using e0, v_venta.cliente_id::text, 'vendido';
  execute c_cli into b using e2, v_venta.cliente_id::text, 'vendido';
  if a - b <> v_venta.total then
    raise exception 'FALLA: al anular, el cliente bajó % y la venta era de %', a - b, v_venta.total;
  end if;

  -- Una venta juntada en una factura cuenta como facturada.
  select v.id, (select sum(l.importe) from public.venta_linea l where l.venta_id = v.id) as importe
    into v_otra
  from public.venta v
  where v.estado = 'cobrada' and v.id <> v_venta.id
    and not exists (select 1 from public.comprobante k where k.venta_id = v.id)
    and not exists (select 1 from public.comprobante_venta cv where cv.venta_id = v.id)
    and not exists (select 1 from public.devolucion d where d.venta_id = v.id)
    and exists (select 1 from public.venta_linea l where l.venta_id = v.id)
  order by v.cobrada_en desc limit 1;
  select id into v_factura from public.comprobante where estado = 'autorizado' order by creado_en desc limit 1;

  r1 := public.reporte_ventas(v_desde, v_hoy)::jsonb;
  insert into public.comprobante_venta (comprobante_id, venta_id) values (v_factura, v_otra.id);
  r2 := public.reporte_ventas(v_desde, v_hoy)::jsonb;
  execute c_fact into a using r1; execute c_fact into b using r2;
  -- Cada renglón del informe viene redondeado: se tolera el centavo.
  if abs((b - a) - v_otra.importe) > 0.05 then
    raise exception 'FALLA: lo facturado subió % y la venta era de %', b - a, v_otra.importe;
  end if;

  raise exception 'PRUEBA OK: devolución de % restada en los tres informes, anulada una sola vez y factura agrupada contada (nada queda escrito)', v_dev;
end;
$$;
