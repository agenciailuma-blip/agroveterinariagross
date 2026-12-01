-- Anular, devolver y ajustar una venta piden su permiso en la base (01/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre después de
-- la migración 20261201210000, o junto con ella en el mismo envío.

do $$
declare
  v_admin uuid;
  v_sin_permiso uuid;
  v_venta uuid;
  v_linea uuid;
  v_estado text;
  v_hechos text := '';
begin
  select u.auth_user_id into v_admin
  from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1;
  -- Cualquier usuario activo cuyo rol no pueda anular ni ajustar.
  select u.auth_user_id into v_sin_permiso
  from public.usuario u
  where u.activo and u.eliminado_en is null and u.auth_user_id is not null
    and not exists (
      select 1 from public.rol_permiso rp
      where rp.rol_id = u.rol_id and rp.permiso_clave in ('ventas.anular', 'ventas.ajustar_total'))
  limit 1;

  -- Una venta cobrada, sin factura, con un renglón.
  select v.id, l.id into v_venta, v_linea
  from public.venta v join public.venta_linea l on l.venta_id = v.id
  where v.estado = 'cobrada' and l.cantidad >= 2
    and not exists (select 1 from public.comprobante c where c.venta_id = v.id)
    and not exists (select 1 from public.comprobante_venta cv where cv.venta_id = v.id)
  limit 1;
  if v_admin is null or v_sin_permiso is null or v_venta is null then
    raise exception 'FALLA: faltan datos para probar (administrador, usuario sin permiso o venta cobrada sin factura)';
  end if;

  -- Nadie de afuera llama a las de adentro, ni sin sesión a las de afuera.
  if has_function_privilege('authenticated', 'public.anular_venta(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.anular_venta(uuid, text)', 'execute') then
    raise exception 'FALLA: anular_venta se puede llamar desde afuera';
  end if;
  if has_function_privilege('authenticated', 'app.anular_venta_con_nota_credito_sin_control(uuid, text)', 'execute')
     or has_function_privilege('authenticated', 'app.devolver_lineas_de_venta_sin_control(uuid, jsonb, text)', 'execute')
     or has_function_privilege('authenticated', 'app.ajustar_total_venta_sin_control(uuid, numeric, text, uuid)', 'execute') then
    raise exception 'FALLA: una función sin control se puede llamar desde afuera';
  end if;
  if has_function_privilege('anon', 'public.anular_venta_con_nota_credito(uuid, text)', 'execute')
     or has_function_privilege('anon', 'public.devolver_lineas_de_venta(uuid, jsonb, text)', 'execute')
     or has_function_privilege('anon', 'public.ajustar_total_venta(uuid, numeric, text, uuid)', 'execute') then
    raise exception 'FALLA: sin sesión se puede llamar';
  end if;
  v_hechos := v_hechos || ' permisos-de-ejecucion';

  -- Sin permiso, ninguna de las tres anda.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_sin_permiso)::text, true);
  begin
    perform public.anular_venta_con_nota_credito(v_venta, 'Prueba');
    raise exception 'FALLA: anuló sin permiso';
  exception when others then
    if sqlerrm not like 'No tenés permiso%' then raise; end if;
  end;
  begin
    perform public.devolver_lineas_de_venta(v_venta,
      jsonb_build_array(jsonb_build_object('venta_linea_id', v_linea, 'cantidad', 1)), 'Prueba');
    raise exception 'FALLA: devolvió sin permiso';
  exception when others then
    if sqlerrm not like 'No tenés permiso%' then raise; end if;
  end;
  begin
    perform public.ajustar_total_venta(v_venta, 1, 'Prueba');
    raise exception 'FALLA: ajustó el total sin permiso';
  exception when others then
    if sqlerrm not like 'No tenés permiso%' then raise; end if;
  end;
  select estado into v_estado from public.venta where id = v_venta;
  if v_estado <> 'cobrada' then raise exception 'FALLA: la venta quedó %', v_estado; end if;
  v_hechos := v_hechos || ' sin-permiso-no';

  -- Con permiso, sí (el Administrador los tiene).
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin)::text, true);
  perform public.devolver_lineas_de_venta(v_venta,
    jsonb_build_array(jsonb_build_object('venta_linea_id', v_linea, 'cantidad', 1)), 'Prueba');
  if not exists (select 1 from public.devolucion where venta_id = v_venta) then
    raise exception 'FALLA: el administrador no pudo devolver';
  end if;
  v_hechos := v_hechos || ' devuelve';

  -- Con una devolución por partes, la anulación entera se rechaza (regla de siempre): llega a la función de adentro.
  begin
    perform public.anular_venta_con_nota_credito(v_venta, 'Prueba');
    raise exception 'FALLA: anuló una venta con devoluciones parciales';
  exception when others then
    if sqlerrm not like 'Esta venta ya tiene devoluciones parciales%' then raise; end if;
  end;
  v_hechos := v_hechos || ' anula-llega-a-la-interna';

  raise exception 'PRUEBA OK:% (nada queda escrito)', v_hechos;
end;
$$;
