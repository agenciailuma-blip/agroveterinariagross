-- Modificar un pedido mayorista (22/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre después de
-- la migración 20261222120000, o junto con ella en el mismo envío.

do $$
declare
  v_admin uuid; v_vend uuid; v_vend_id uuid; v_otro uuid; v_cliente uuid;
  v_id uuid := gen_random_uuid(); v_ajeno uuid := gen_random_uuid();
  v_prod uuid[]; v_lista uuid; v_n int; v_num numeric; v_p public.pedido_mayorista;
  v_hechos text := '';
begin
  select u.auth_user_id into v_admin from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1;
  select u.auth_user_id, u.id into v_vend, v_vend_id from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Vendedor de calle' and u.activo and u.auth_user_id is not null limit 1;
  select u.auth_user_id into v_otro from public.usuario u
  where u.activo and u.eliminado_en is null and u.auth_user_id is not null
    and not exists (select 1 from public.rol_permiso rp where rp.rol_id = u.rol_id
                    and rp.permiso_clave in ('mayorista.vender', 'mayorista.atender')) limit 1;
  select c.id into v_cliente from public.cliente c where c.mayorista and c.activo and c.eliminado_en is null limit 1;
  v_lista := app.lista_mayorista_de(v_cliente);
  select array_agg(x.producto_id) into v_prod from (
    select ppl.producto_id from public.producto_precio_lista ppl join public.producto p on p.id = ppl.producto_id
    where ppl.lista_precio_id = v_lista and p.activo and p.eliminado_en is null limit 3) x;
  if v_admin is null or v_vend is null or v_cliente is null or coalesce(array_length(v_prod, 1), 0) < 3 then
    raise exception 'FALLA: faltan datos para probar';
  end if;

  if has_function_privilege('anon', 'public.mayorista_modificar_pedido(uuid, jsonb, text, integer)', 'execute')
     or has_function_privilege('anon', 'public.mayorista_confirmar_pedido(uuid, jsonb, integer)', 'execute')
     or has_function_privilege('anon', 'public.mayorista_pedidos(text, date, date, text, text)', 'execute') then
    raise exception 'FALLA: sin sesión se puede llamar';
  end if;

  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_vend)::text, true);
  perform public.mayorista_enviar_pedido(v_id, v_cliente, jsonb_build_array(
    jsonb_build_object('producto_id', v_prod[1], 'cantidad', 2), jsonb_build_object('producto_id', v_prod[2], 'cantidad', 1)));
  update public.pedido_mayorista_linea set precio = 7, precio_lista = 7 where pedido_id = v_id and producto_id = v_prod[1];

  -- El vendedor: cambia una cantidad, saca uno y agrega otro. El precio que mande no vale.
  perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(
    jsonb_build_object('producto_id', v_prod[1], 'cantidad', 5, 'precio', 1),
    jsonb_build_object('producto_id', v_prod[3], 'cantidad', 1, 'precio', 1)), ' Nota ', 0);
  select * into v_p from public.pedido_mayorista where id = v_id;
  if v_p.revision <> 1 or v_p.modificado_por <> v_vend_id or v_p.modificado_en is null or v_p.observaciones <> 'Nota' or v_p.estado <> 'pendiente' then
    raise exception 'FALLA: el pedido quedó %', v_p; end if;
  select count(*) into v_n from public.pedido_mayorista_linea where pedido_id = v_id;
  if v_n <> 2 then raise exception 'FALLA: % renglones', v_n; end if;
  if not exists (select 1 from public.pedido_mayorista_linea where pedido_id = v_id and producto_id = v_prod[1] and cantidad = 5 and precio = 7 and precio_lista = 7) then
    raise exception 'FALLA: no conservó el precio'; end if;
  select precio into v_num from public.producto_precio_lista where producto_id = v_prod[3] and lista_precio_id = v_lista;
  if not exists (select 1 from public.pedido_mayorista_linea where pedido_id = v_id and producto_id = v_prod[3] and precio = v_num) then
    raise exception 'FALLA: el agregado no va al precio de hoy'; end if;
  if not exists (select 1 from public.mayorista_pedidos('pendientes') m where m.id = v_id and m.revision = 1 and m.modificado_por_nombre is not null) then
    raise exception 'FALLA: la lista no lo muestra'; end if;
  v_hechos := v_hechos || ' modifica precios lista';

  -- Con una revisión vieja, vacío, NaN o repetido: no, y no queda a medias.
  begin
    perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1)), null, 0);
    raise exception 'FALLA: revisión vieja';
  exception when others then if sqlerrm not like 'El pedido cambió%' then raise; end if; end;
  begin
    perform public.mayorista_modificar_pedido(v_id, '[]'::jsonb, null, 1);
    raise exception 'FALLA: vacío';
  exception when others then if sqlerrm not like 'El pedido quedaría sin productos%' then raise; end if; end;
  begin
    perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 'NaN')), null, 1);
    raise exception 'FALLA: NaN';
  exception when others then if sqlerrm not like 'Hay una cantidad%' then raise; end if; end;
  begin
    perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(
      jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1), jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1)), null, 1);
    raise exception 'FALLA: repetido';
  exception when others then if sqlerrm not like 'Hay un producto%' then raise; end if; end;
  select count(*) into v_n from public.pedido_mayorista_linea where pedido_id = v_id;
  if v_n <> 2 then raise exception 'FALLA: quedó a medias con % renglones', v_n; end if;
  v_hechos := v_hechos || ' rechazos';

  -- El de otro, no; y sin permiso, tampoco.
  insert into public.pedido_mayorista (id, cliente_id, vendedor_id) values (v_ajeno, v_cliente, null);
  begin
    perform public.mayorista_modificar_pedido(v_ajeno, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1)), null, 0);
    raise exception 'FALLA: modificó uno ajeno';
  exception when others then if sqlerrm not like 'No podés modificar%' then raise; end if; end;
  if v_otro is not null then
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_otro)::text, true);
    begin
      perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1)), null, 1);
      raise exception 'FALLA: sin permiso pudo';
    exception when others then if sqlerrm not like 'No tenés permiso%' then raise; end if; end;
    v_hechos := v_hechos || ' sin-permiso';
  end if;
  v_hechos := v_hechos || ' ajeno-no';

  -- El local: corroborar con lo viejo no, con lo último sí. Después el vendedor ya no lo toca.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin)::text, true);
  begin
    perform public.mayorista_confirmar_pedido(v_id, null, 0);
    raise exception 'FALLA: corroboró lo viejo';
  exception when others then if sqlerrm not like 'El vendedor modificó%' then raise; end if; end;
  perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 5, 'precio', 9)), null, 1);
  if not exists (select 1 from public.pedido_mayorista_linea where pedido_id = v_id and precio = 7 and precio_lista = 7) then
    raise exception 'FALLA: el local le cambió el precio al pedido del vendedor'; end if;

  -- La autorización del vencido: si el total baja, sigue; si sube, se pide de nuevo.
  update public.pedido_mayorista set vencido_autorizado_en = now(), vencido_autorizado_monto = 1 where id = v_id;
  perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 4)), null, 2);
  if (select vencido_autorizado_en from public.pedido_mayorista where id = v_id) is null then
    raise exception 'FALLA: se perdió la autorización al bajar'; end if;
  perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 6)), null, 3);
  if (select vencido_autorizado_en from public.pedido_mayorista where id = v_id) is not null then
    raise exception 'FALLA: la autorización siguió con un total mayor'; end if;

  -- En un pedido propio, con el permiso, el precio sí.
  update public.pedido_mayorista set vendedor_id = (select u.id from public.usuario u where u.auth_user_id = v_admin) where id = v_ajeno;
  insert into public.pedido_mayorista_linea (pedido_id, orden, producto_id, cantidad, precio_lista, precio) values (v_ajeno, 1, v_prod[1], 1, 7, 7);
  perform public.mayorista_modificar_pedido(v_ajeno, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1, 'precio', 9)), null, 0);
  if not exists (select 1 from public.pedido_mayorista_linea where pedido_id = v_ajeno and precio = 9 and precio_lista = 7) then
    raise exception 'FALLA: en el propio no cambió el precio'; end if;
  v_hechos := v_hechos || ' vencido precio-propio';

  begin
    perform public.mayorista_confirmar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 'NaN')), 4);
    raise exception 'FALLA: corroboró NaN';
  exception when others then if sqlerrm not like 'Hay una cantidad%' then raise; end if; end;
  perform public.mayorista_confirmar_pedido(v_id, null, 4);
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_vend)::text, true);
  begin
    perform public.mayorista_modificar_pedido(v_id, jsonb_build_array(jsonb_build_object('producto_id', v_prod[1], 'cantidad', 1)), null, 4);
    raise exception 'FALLA: modificó uno corroborado';
  exception when others then if sqlerrm not like 'El local ya corroboró%' then raise; end if; end;
  -- Una PC con la versión anterior corrobora como siempre, sin la revisión.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin)::text, true);
  perform public.mayorista_confirmar_pedido(p_id => v_id, p_cantidades => null);
  v_hechos := v_hechos || ' corrobora version-anterior';

  raise exception 'PRUEBA OK:% (nada queda escrito)', v_hechos;
end;
$$;
