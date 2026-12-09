-- ═══════════════════════════════════════════════════════════════
-- PRUEBAS DEL AVISO DE PEDIDO WEB NUEVO, CONTRA LA BASE REAL
-- (20261209120000_aviso_de_pedido_web_nuevo.sql)
--
-- Se corre igual que las otras: entera, y termina siempre con un error
-- a propósito que deshace todo lo que creó (también los mails anotados:
-- la llamada a la función de mails sale recién al confirmar, y esto
-- nunca confirma).
--   · «OK: n comprobaciones»  → anduvo todo.
--   · «FALLA: …»              → la primera que no anduvo, y por qué.
-- ═══════════════════════════════════════════════════════════════

create function pg_temp.comprobar(p_ok boolean, p_que text)
returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLA: %', p_que; end if;
  perform set_config('prueba.n', (coalesce(nullif(current_setting('prueba.n', true), ''), '0')::integer + 1)::text, true);
end $$;

create function pg_temp.como(p_auth_user_id uuid)
returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_auth_user_id, 'role', 'authenticated')::text, true)
$$;

create function pg_temp.pedido(p_numero text, p_producto uuid, p_mail text)
returns uuid language plpgsql as $$
begin
  perform app.registrar_pedido_de_la_tienda(app.canal_de_la_tienda(), jsonb_build_object(
    'numero', p_numero, 'pagado', true,
    'comprador', jsonb_build_object('nombre', 'Comprador ' || p_numero, 'email', p_mail),
    'entrega', jsonb_build_object('tipo', 'envio', 'domicilio', 'Calle 1', 'localidad', 'Oberá'),
    'productos', jsonb_build_array(jsonb_build_object('id', p_producto, 'cantidad', 1, 'precio', 1000))));
  return (select id from public.pedido_tienda where numero_externo = p_numero);
end $$;

create function pg_temp.mails(p_pedido uuid, p_tipo text)
returns integer language sql as $$
  -- Del «nuevo» se cuentan sólo las direcciones de la prueba: la gente real con aviso también recibe.
  select count(*)::integer from public.pedido_tienda_mail
  where pedido_id = p_pedido and tipo = p_tipo
    and (p_tipo <> 'nuevo' or destinatario ilike 'aviso-%@prueba-gross.com.ar')
$$;

do $$
declare
  v_admin    uuid;
  v_vendedor uuid;
  v_vend_id  uuid;
  v_u1       uuid;
  v_u2       uuid;
  v_inactivo uuid;
  v_prod     uuid;
  v_p        uuid;
  v_n        integer;
begin
  perform pg_temp.comprobar(app.envio_de_mails_activo(), 'el envío de mails está apagado: así no se puede probar');

  select u.auth_user_id into v_admin
  from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Administrador' and u.activo and u.eliminado_en is null and u.auth_user_id is not null
  limit 1;
  select u.auth_user_id, u.id into v_vendedor, v_vend_id
  from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Vendedor' and u.activo and u.eliminado_en is null and u.auth_user_id is not null
  limit 1;
  perform pg_temp.comprobar(v_admin is not null and v_vendedor is not null, 'falta un Administrador o un Vendedor con cuenta para probar');

  -- Dos personas activas y una inactiva, creadas para la prueba.
  insert into public.usuario (nombre, rol_id, activo)
    select 'PRUEBA AVISO 1', id, true from public.rol where nombre = 'Vendedor' returning id into v_u1;
  insert into public.usuario (nombre, rol_id, activo)
    select 'PRUEBA AVISO 2', id, true from public.rol where nombre = 'Vendedor' returning id into v_u2;
  insert into public.usuario (nombre, rol_id, activo)
    select 'PRUEBA AVISO 3', id, false from public.rol where nombre = 'Vendedor' returning id into v_inactivo;

  insert into public.producto (codigo, nombre_interno, nombre_publico, precio_venta)
    values ('PRUEBA-AV-A', 'PRUEBA AVISO A', 'Producto aviso', 1000) returning id into v_prod;
  insert into public.canal_producto (canal_id, producto_id, publicar) values (app.canal_de_la_tienda(), v_prod, true);
  insert into public.movimiento_stock (producto_id, tipo, cantidad, motivo, referencia_tipo)
    values (v_prod, 'carga_inicial', 50, 'Prueba del aviso de pedido web', 'manual');

  -- ─── 1. Quién puede cargar los avisos ───
  perform pg_temp.como(v_admin);
  set local role authenticated;
  insert into public.aviso_pedido_web (usuario_id, mail) values
    (v_u1, 'aviso-uno@prueba-gross.com.ar'), (v_u2, 'Aviso-Dos@prueba-gross.com.ar'), (v_inactivo, 'aviso-tres@prueba-gross.com.ar');
  perform pg_temp.comprobar((select count(*) = 3 from public.aviso_pedido_web where usuario_id in (v_u1, v_u2, v_inactivo)),
    'quien administra usuarios no pudo cargar los avisos');
  begin
    insert into public.aviso_pedido_web (usuario_id, mail) values (v_u1, 'no es un mail') on conflict (usuario_id) do update set mail = excluded.mail;
    perform pg_temp.comprobar(false, 'se guardó un mail de aviso sin forma de mail');
  exception when check_violation then perform pg_temp.comprobar(true, '');
  end;

  perform pg_temp.como(v_vendedor);
  perform pg_temp.comprobar((select count(*) = 0 from public.aviso_pedido_web), 'alguien sin «usuarios.gestionar» ve los mails de aviso');
  begin
    insert into public.aviso_pedido_web (usuario_id, mail) values (v_vend_id, 'x@prueba-gross.com.ar');
    perform pg_temp.comprobar(false, 'alguien sin «usuarios.gestionar» cargó un aviso');
  exception when insufficient_privilege then perform pg_temp.comprobar(true, '');
  end;
  reset role;

  -- ─── 2. Entra un pedido: un «nuevo» por persona activa; al comprador, su «recibido» de siempre ───
  v_p := pg_temp.pedido('PRUEBA-AV-1', v_prod, 'comprador@prueba-gross.com.ar');
  perform pg_temp.comprobar(pg_temp.mails(v_p, 'nuevo') = 2, format('salieron %s avisos «nuevo» y eran 2', pg_temp.mails(v_p, 'nuevo')));
  perform pg_temp.comprobar(
    not exists (select 1 from public.pedido_tienda_mail where pedido_id = v_p and tipo = 'nuevo' and destinatario ilike 'aviso-tres%'),
    'le salió el aviso a una persona inactiva');
  perform pg_temp.comprobar(pg_temp.mails(v_p, 'recibido') = 1
    and exists (select 1 from public.pedido_tienda_mail where pedido_id = v_p and tipo = 'recibido' and destinatario = 'comprador@prueba-gross.com.ar'),
    'el comprador no tiene su «recibimos tu pedido», o tiene más de uno');

  -- El pedido avanza: el comprador recibe su «salió» una sola vez, y el «nuevo» no se repite.
  update public.pedido_tienda set estado = 'preparado' where id = v_p;
  update public.pedido_tienda set estado = 'entregado' where id = v_p;
  perform pg_temp.comprobar(pg_temp.mails(v_p, 'salio') = 1 and pg_temp.mails(v_p, 'nuevo') = 2,
    'al cambiar de estado se repitió o faltó un mail');

  -- ─── 3. Un pedido de prueba de la tienda no avisa al local ───
  v_p := pg_temp.pedido('PRUEBA-AV-2', v_prod, 'test@example.com');
  perform pg_temp.comprobar(pg_temp.mails(v_p, 'nuevo') = 0, 'un pedido con dirección de prueba avisó al local');

  -- Una persona borrada tampoco recibe.
  update public.usuario set eliminado_en = now() where id = v_u2;
  v_p := pg_temp.pedido('PRUEBA-AV-3', v_prod, null);
  perform pg_temp.comprobar(pg_temp.mails(v_p, 'nuevo') = 1, 'le salió el aviso a una persona borrada, o el pedido sin mail del comprador no avisó');

  -- ─── 4. El numerito cuenta sólo pedidos por preparar o entregar ───
  perform pg_temp.como(v_admin);
  select count(*) into v_n from public.pedido_tienda where estado in ('recibido', 'preparado');
  perform pg_temp.comprobar(public.pedidos_web_pendientes() = v_n, 'el contador del menú suma algo más que los pedidos por preparar o entregar');

  perform pg_temp.comprobar(
    not has_function_privilege('authenticated', 'app.pedido_tienda_avisa_al_local()', 'execute'),
    'el disparador del aviso se puede llamar desde la app');

  raise exception 'OK: % comprobaciones', current_setting('prueba.n');
end $$;
