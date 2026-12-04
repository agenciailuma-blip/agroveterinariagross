-- ═══════════════════════════════════════════════════════════════
-- PRUEBAS DEL RELOJ DE SINCRONIZACIÓN, CONTRA LA BASE REAL
--
-- Se corre entera y termina siempre con un error a propósito que deshace
-- todo lo que tocó.
--   · «OK: n comprobaciones»  → anduvo todo.
--   · «FALLA: …»              → la primera que no anduvo, y por qué.
--
-- Corre como un usuario activo SIN permiso de configuración (el caso de
-- un vendedor en el mostrador) y como alguien sin cuenta.
-- ═══════════════════════════════════════════════════════════════

create function pg_temp.comprobar(p_ok boolean, p_que text)
returns void language plpgsql as $$
begin
  if not coalesce(p_ok, false) then raise exception 'FALLA: %', p_que; end if;
  perform set_config('prueba.n', (coalesce(nullif(current_setting('prueba.n', true), ''), '0')::integer + 1)::text, true);
end $$;

create function pg_temp.falla(p_sql text, p_mensaje text, p_que text)
returns void language plpgsql as $$
begin
  execute p_sql;
  perform pg_temp.comprobar(false, p_que);
exception when raise_exception then
  perform pg_temp.comprobar(sqlerrm like p_mensaje, p_que || ' — dijo: ' || sqlerrm);
end $$;

do $$
declare
  v_vendedor uuid; v_terminal uuid; v_ayer timestamptz := now() - interval '1 day';
begin
  select u.auth_user_id into v_vendedor from public.usuario u
  where u.activo and u.eliminado_en is null and u.auth_user_id is not null
    and not app.usuario_tiene_permiso(u.id, 'configuracion.gestionar')
  limit 1;
  perform pg_temp.comprobar(v_vendedor is not null, 'no hay un usuario activo sin permiso de configuración para probar');

  select id into v_terminal from public.terminal
  where activo and eliminado_en is null and tipo in ('caja', 'mostrador') limit 1;
  perform pg_temp.comprobar(v_terminal is not null, 'no hay una terminal activa para probar');

  -- El reloj arranca en «ayer», con un error viejo.
  update public.terminal set ultima_sincronizacion = v_ayer, ultimo_error_sync = 'viejo' where id = v_terminal;

  perform set_config('request.jwt.claims', json_build_object('sub', v_vendedor, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  -- ─── 1. Un vendedor que sincroniza bien adelanta el reloj ───
  perform public.registrar_sincronizacion(v_terminal, 'completa', null, 0, 5, 0, 100, 'ok', null);
  perform set_config('role', 'none', true);
  perform pg_temp.comprobar(
    (select ultima_sincronizacion = now() and ultimo_error_sync is null from public.terminal where id = v_terminal),
    'con un vendedor, la sincronización buena no adelantó el reloj ni limpió el error');

  -- ─── 2. Un «parcial» no adelanta el reloj, guarda su mensaje en la bitácora y deja el error en blanco ───
  update public.terminal set ultima_sincronizacion = v_ayer, ultimo_error_sync = 'viejo' where id = v_terminal;
  perform set_config('role', 'authenticated', true);
  perform public.registrar_sincronizacion(v_terminal, 'completa', null, 0, 0, 0, 100, 'parcial', 'Trabada: número repetido');
  perform set_config('role', 'none', true);
  perform pg_temp.comprobar(
    (select ultima_sincronizacion = v_ayer and ultimo_error_sync is null from public.terminal where id = v_terminal),
    'el parcial adelantó el reloj o dejó un error en la terminal (la tienda dejaría de confiar)');
  perform pg_temp.comprobar(
    exists (select 1 from public.sincronizacion where terminal_id = v_terminal and resultado = 'parcial'
              and error_mensaje = 'Trabada: número repetido' and creado_en = now()),
    'el mensaje del parcial no quedó en la bitácora');

  -- ─── 3. Un error queda en la terminal, como antes ───
  perform set_config('role', 'authenticated', true);
  perform public.registrar_sincronizacion(v_terminal, 'completa', null, 0, 0, 0, null, 'error', 'Sin conexión');
  perform set_config('role', 'none', true);
  perform pg_temp.comprobar(
    (select ultima_sincronizacion = v_ayer and ultimo_error_sync = 'Sin conexión' from public.terminal where id = v_terminal),
    'el error no quedó en la terminal o adelantó el reloj');

  -- ─── 4. Lo que no se puede ───
  perform set_config('role', 'authenticated', true);
  perform pg_temp.falla(format('select public.registrar_sincronizacion(%L, %L)', gen_random_uuid(), 'completa'),
    'La terminal no existe%', 'se informó una sincronización de una terminal que no existe');

  perform set_config('role', 'none', true);
  update public.terminal set activo = false where id = v_terminal;
  perform set_config('role', 'authenticated', true);
  perform pg_temp.falla(format('select public.registrar_sincronizacion(%L, %L)', v_terminal, 'completa'),
    'La terminal no existe%', 'se informó una sincronización de una terminal dada de baja');
  perform set_config('role', 'none', true);
  update public.terminal set activo = true where id = v_terminal;
  perform set_config('role', 'authenticated', true);

  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  perform pg_temp.falla(format('select public.registrar_sincronizacion(%L, %L)', v_terminal, 'completa'),
    'No tenés permiso%', 'alguien sin cuenta informó una sincronización');

  raise exception 'OK: % comprobaciones', current_setting('prueba.n');
end $$;
