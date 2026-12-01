-- Descartar una venta de la cola de caja (01/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre después de
-- la migración 20261201190000, o junto con ella en el mismo envío.

do $$
declare
  v_admin uuid;
  v_sin_permiso uuid;
  v_local uuid;
  v_web uuid;
  v_cobrada uuid;
  v_con_pago uuid;
  v_estado text;
  v_hechos text := '';
  v_resultado text;
begin
  select u.auth_user_id into v_admin
  from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1;
  -- Cualquier usuario activo cuyo rol no pueda anular ventas.
  select u.auth_user_id into v_sin_permiso
  from public.usuario u
  where u.activo and u.eliminado_en is null and u.auth_user_id is not null
    and not exists (
      select 1 from public.rol_permiso rp
      where rp.rol_id = u.rol_id and rp.permiso_clave = 'ventas.anular')
  limit 1;

  select v.id into v_local from public.venta v
  where v.estado = 'en_caja' and not exists (select 1 from public.pedido_tienda t where t.venta_id = v.id)
  order by v.enviada_caja_en limit 1;
  select v.id into v_web from public.venta v
  where v.estado = 'en_caja' and exists (select 1 from public.pedido_tienda t where t.venta_id = v.id) limit 1;
  select v.id into v_cobrada from public.venta v where v.estado = 'cobrada' limit 1;
  if v_local is null or v_cobrada is null or v_admin is null or v_sin_permiso is null then
    raise exception 'FALLA: faltan datos para probar (venta en cola, cobrada, administrador o usuario sin permiso)';
  end if;

  if has_function_privilege('anon', 'public.descartar_venta_en_caja(uuid, text)', 'execute') then
    raise exception 'FALLA: sin sesión se puede llamar';
  end if;
  v_hechos := v_hechos || ' sin-sesion';

  -- Sin el permiso, no.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_sin_permiso)::text, true);
  begin
    perform public.descartar_venta_en_caja(v_local, 'Prueba');
    raise exception 'FALLA: alguien sin permiso pudo descartar';
  exception when others then
    if sqlerrm not like 'No tenés permiso%' then raise; end if;
  end;
  v_hechos := v_hechos || ' sin-permiso';

  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin)::text, true);

  -- Sin motivo, no.
  begin
    perform public.descartar_venta_en_caja(v_local, ' ');
    raise exception 'FALLA: sin motivo';
  exception when others then
    if sqlerrm not like 'Hay que indicar el motivo%' then raise; end if;
  end;

  -- Una cobrada, no.
  begin
    perform public.descartar_venta_en_caja(v_cobrada, 'Prueba');
    raise exception 'FALLA: descartó una venta cobrada';
  exception when others then
    if sqlerrm not like 'La venta está cobrada%' then raise; end if;
  end;
  select estado into v_estado from public.venta where id = v_cobrada;
  if v_estado <> 'cobrada' then raise exception 'FALLA: la cobrada quedó %', v_estado; end if;
  v_hechos := v_hechos || ' cobrada-no';

  -- Un pedido de la tienda, no.
  if v_web is not null then
    begin
      perform public.descartar_venta_en_caja(v_web, 'Prueba');
      raise exception 'FALLA: descartó un pedido web';
    exception when others then
      if sqlerrm not like 'Es un pedido de la tienda%' then raise; end if;
    end;
    v_hechos := v_hechos || ' web-no';
  end if;

  -- Una de la cola, sí: queda anulada con su motivo.
  perform public.descartar_venta_en_caja(v_local, '  Se rehízo la venta  ');
  select estado || '|' || coalesce(motivo_anulacion, '') into v_resultado from public.venta where id = v_local;
  if v_resultado <> 'anulada|Se rehízo la venta' then raise exception 'FALLA: quedó %', v_resultado; end if;
  v_hechos := v_hechos || ' descarta';

  -- Con un pago ya cargado, no: el cobro quedó a medio subir.
  select v.id into v_con_pago from public.venta v
  where v.estado = 'en_caja' and v.id <> v_local
    and not exists (select 1 from public.pedido_tienda t where t.venta_id = v.id)
  limit 1;
  if v_con_pago is not null then
    insert into public.venta_pago (venta_id, medio_pago_id, importe)
    select v_con_pago, (select id from public.medio_pago limit 1), 1;
    begin
      perform public.descartar_venta_en_caja(v_con_pago, 'Prueba');
      raise exception 'FALLA: descartó una venta con un pago cargado';
    exception when others then
      if sqlerrm not like 'La venta ya tiene un cobro cargado%' then raise; end if;
    end;
    v_hechos := v_hechos || ' con-pago-no';
  end if;

  -- Y no se descarta dos veces.
  begin
    perform public.descartar_venta_en_caja(v_local, 'Prueba');
    raise exception 'FALLA: la descartó dos veces';
  exception when others then
    if sqlerrm not like 'La venta ya estaba descartada%' then raise; end if;
  end;
  v_hechos := v_hechos || ' una-vez';

  raise exception 'PRUEBA OK:% (nada queda escrito)', v_hechos;
end;
$$;
