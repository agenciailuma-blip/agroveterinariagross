-- Promos · Trivia con cartas (03/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre después de
-- la migración 20261203180000, o junto con ella en el mismo envío.

do $$
declare
  v_admin       uuid;
  v_sin_permiso uuid;
  v_id          uuid := gen_random_uuid();
  v_slug        text := 'prueba-fabrica-' || substr(md5(random()::text), 1, 6);
  v_trivia      jsonb;
  v_r           json;
  v_r2          json;
  v_part        public.promo_participacion;
  v_hechos      text := '';
begin
  if (select current_database()) is null or not exists (select 1 from public.permiso where clave = 'promos.administrar') then
    raise exception 'FALLA: falta la migración de Promos (o es otra base)';
  end if;

  select u.auth_user_id into v_admin
  from public.usuario u join public.rol r on r.id = u.rol_id
  where r.nombre = 'Administrador' and u.activo and u.auth_user_id is not null limit 1;
  select u.auth_user_id into v_sin_permiso
  from public.usuario u
  where u.activo and u.eliminado_en is null and u.auth_user_id is not null
    and not exists (select 1 from public.rol_permiso rp
                    where rp.rol_id = u.rol_id and rp.permiso_clave = 'promos.administrar')
  limit 1;
  if v_admin is null or v_sin_permiso is null then
    raise exception 'FALLA: faltan usuarios para probar';
  end if;

  -- Sin sesión: ninguna tabla, sólo las tres funciones públicas.
  if has_table_privilege('anon', 'public.promo_trivia', 'select')
     or has_table_privilege('anon', 'public.promo_participacion', 'select') then
    raise exception 'FALLA: sin sesión se leen las tablas';
  end if;
  if has_function_privilege('anon', 'public.guardar_promo_trivia(uuid, jsonb)', 'execute')
     or has_function_privilege('anon', 'public.promo_premio_entregado(uuid, boolean)', 'execute') then
    raise exception 'FALLA: sin sesión se puede editar';
  end if;
  if not has_function_privilege('anon', 'public.promo_trivia_participar(text, jsonb)', 'execute')
     or not has_function_privilege('anon', 'public.promo_trivia_publica(text)', 'execute')
     or not has_function_privilege('anon', 'public.promo_trivia_consultar(text, text, text)', 'execute') then
    raise exception 'FALLA: el enlace público no puede llamar a sus funciones';
  end if;
  v_hechos := v_hechos || ' sin-sesion';

  v_trivia := jsonb_build_object(
    'nombre', 'Prueba de la fábrica', 'slug', v_slug, 'estado', 'activa',
    'titulo', '¡Jugá!', 'texto', 'Hola', 'final', 'cartas', 'premio', 'Muestra gratis',
    'preguntas', jsonb_build_array(
      jsonb_build_object('tipo', 'si_no', 'texto', '¿El perro come chocolate?', 'correcta', 1, 'acierto', 'Bien', 'error', 'No'),
      jsonb_build_object('tipo', 'opciones', 'texto', '¿Qué porcentaje?', 'opciones', jsonb_build_array('50 %', '75 %', '100 %'), 'correcta', 2, 'acierto', 'Sí', 'error', 'No')
    ));

  -- Sin el permiso, no se guarda.
  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_sin_permiso)::text, true);
  begin
    perform public.guardar_promo_trivia(v_id, v_trivia);
    raise exception 'FALLA: alguien sin permiso pudo guardar';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  v_hechos := v_hechos || ' sin-permiso';

  perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub', v_admin)::text, true);

  -- Una correcta fuera de rango no entra.
  begin
    perform public.guardar_promo_trivia(v_id, jsonb_set(v_trivia, '{preguntas,1,correcta}', '5'));
    raise exception 'FALLA: entró una correcta fuera de rango';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  -- Una dirección con espacios tampoco.
  begin
    perform public.guardar_promo_trivia(v_id, jsonb_set(v_trivia, '{slug}', '"Con Espacios"'));
    raise exception 'FALLA: entró una dirección inválida';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  v_hechos := v_hechos || ' validaciones';

  perform public.guardar_promo_trivia(v_id, jsonb_set(v_trivia, '{premio}', '""'));
  if (select premio from public.promo_trivia where id = v_id) <> '' then
    raise exception 'FALLA: el premio vacío no quedó vacío';
  end if;
  v_hechos := v_hechos || ' premio-vacio';
  perform public.guardar_promo_trivia(v_id, v_trivia);
  v_r := public.promo_trivia_publica(upper(v_slug));
  if v_r is null or json_array_length(v_r->'preguntas') <> 2 then
    raise exception 'FALLA: la trivia pública no llega';
  end if;
  v_hechos := v_hechos || ' guardar';

  -- Participar: datos incompletos, no.
  begin
    perform public.promo_trivia_participar(v_slug, jsonb_build_object(
      'nombre', 'Ana', 'localidad', 'Oberá', 'whatsapp', '3755 123456', 'mascota', 'perro', 'edad', 'adulto', 'alimento', 'Balanceado',
      'consentimiento', true, 'respuestas', jsonb_build_array(1, 2)) - 'alimento');
    raise exception 'FALLA: participó sin decir qué come';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    perform public.promo_trivia_participar(v_slug, jsonb_build_object(
      'nombre', 'Ana', 'localidad', 'Oberá', 'whatsapp', '3755 123456', 'mascota', 'perro', 'edad', 'adulto', 'alimento', 'Balanceado',
      'consentimiento', true, 'respuestas', jsonb_build_array(1)));
    raise exception 'FALLA: participó con respuestas de menos';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;

  begin
    perform public.promo_trivia_participar(v_slug, jsonb_build_object(
      'nombre', 'Ana', 'localidad', 'Oberá', 'whatsapp', '3755 15 123456', 'mascota', 'perro', 'edad', 'adulto', 'alimento', 'Balanceado',
      'consentimiento', true, 'respuestas', jsonb_build_array(1, 0)));
    raise exception 'FALLA: entró un WhatsApp con el 15';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;

  v_r := public.promo_trivia_participar(v_slug, jsonb_build_object(
    'nombre', 'Ana', 'localidad', 'Oberá', 'whatsapp', '03755 123456', 'mascota', 'perro', 'edad', 'adulto', 'alimento', 'Balanceado',
    'consentimiento', false, 'respuestas', jsonb_build_array(1, 0)));
  if (v_r->>'ya_participaste')::boolean or v_r->>'codigo' !~ '^GROSS-[A-Z0-9]{6}$' then
    raise exception 'FALLA: no dio código (%)', v_r;
  end if;
  select * into v_part from public.promo_participacion where codigo = v_r->>'codigo';
  if v_part.whatsapp <> '3755123456' or v_part.aciertos <> 1 or v_part.preguntas <> 2
     or v_part.consentimiento or v_part.alimento <> 'Balanceado' then
    raise exception 'FALLA: guardó mal (whatsapp %, aciertos %)', v_part.whatsapp, v_part.aciertos;
  end if;
  v_hechos := v_hechos || ' participar';

  -- El mismo WhatsApp con otro nombre: no le da el código de Ana.
  begin
    perform public.promo_trivia_participar(v_slug, jsonb_build_object(
      'nombre', 'Otra', 'localidad', 'Posadas', 'whatsapp', '3755123456', 'mascota', 'gato', 'edad', 'senior', 'alimento', 'Casera',
      'consentimiento', true, 'respuestas', jsonb_build_array(1, 2)));
    raise exception 'FALLA: con otro nombre dio el código de otra persona';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  begin
    perform public.promo_trivia_consultar(v_slug, '3755123456', 'Beto');
    raise exception 'FALLA: consultar con otro nombre no avisó';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
    if sqlerrm not like '%ya participó%' then raise exception 'FALLA: consultar con otro nombre: %', sqlerrm; end if;
  end;

  -- El mismo WhatsApp escrito de otra forma, y el mismo nombre: su premio de antes.
  v_r2 := public.promo_trivia_participar(v_slug, jsonb_build_object(
    'nombre', 'ANA maría', 'localidad', 'Posadas', 'whatsapp', '+54 9 3755 12-3456', 'mascota', 'gato', 'edad', 'senior', 'alimento', 'Casera',
    'consentimiento', true, 'respuestas', jsonb_build_array(1, 2)));
  if not (v_r2->>'ya_participaste')::boolean or v_r2->>'codigo' <> v_r->>'codigo' then
    raise exception 'FALLA: dejó participar dos veces (%)', v_r2;
  end if;
  if (select count(*) from public.promo_participacion where trivia_id = v_id) <> 1 then
    raise exception 'FALLA: quedaron dos participaciones';
  end if;
  v_r2 := public.promo_trivia_consultar(v_slug, '5493755123456', 'Ána');
  if v_r2 is null or v_r2->>'codigo' <> v_r->>'codigo' then
    raise exception 'FALLA: consultar no encontró la participación';
  end if;
  if public.promo_trivia_consultar(v_slug, '3755999999', 'Ana') is not null then
    raise exception 'FALLA: consultar encontró a alguien que no jugó';
  end if;
  v_hechos := v_hechos || ' una-vez';

  -- Entregar y deshacer.
  perform public.promo_premio_entregado(v_part.id, true);
  if (select entregado_en from public.promo_participacion where id = v_part.id) is null then
    raise exception 'FALLA: no quedó entregado';
  end if;
  perform public.promo_premio_entregado(v_part.id, false);
  if (select entregado_en from public.promo_participacion where id = v_part.id) is not null then
    raise exception 'FALLA: no se deshizo la entrega';
  end if;
  v_hechos := v_hechos || ' entregar';

  -- Cerrada: avisa y no deja jugar.
  perform public.guardar_promo_trivia(v_id, jsonb_set(v_trivia, '{estado}', '"cerrada"'));
  v_r := public.promo_trivia_publica(v_slug);
  if v_r->>'estado' <> 'cerrada' or v_r->'preguntas' is not null then
    raise exception 'FALLA: la cerrada se sigue mostrando';
  end if;
  begin
    perform public.promo_trivia_participar(v_slug, jsonb_build_object(
      'nombre', 'Beto', 'localidad', 'Oberá', 'whatsapp', '3755 654321', 'mascota', 'perro', 'edad', 'adulto', 'alimento', 'Balanceado',
      'consentimiento', true, 'respuestas', jsonb_build_array(1, 2)));
    raise exception 'FALLA: se pudo jugar una cerrada';
  exception when others then
    if sqlerrm like 'FALLA%' then raise; end if;
  end;
  -- Un borrador no se ve.
  perform public.guardar_promo_trivia(v_id, jsonb_set(v_trivia, '{estado}', '"borrador"'));
  if public.promo_trivia_publica(v_slug) is not null then
    raise exception 'FALLA: el borrador se ve desde afuera';
  end if;
  v_hechos := v_hechos || ' cerrada-y-borrador';

  raise exception 'PRUEBA OK:%', v_hechos;
end;
$$;
