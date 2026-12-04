-- ═══════════════════════════════════════════════════════════════
-- EL RELOJ DE SINCRONIZACIÓN DE CADA TERMINAL
--
-- registrar_sincronizacion() corría con los permisos de quien usa la
-- PC. La constancia en `sincronizacion` se guardaba, pero el update de
-- `terminal` choca con la regla terminal_update (pide
-- configuracion.gestionar): con un vendedor en la PC no tocaba ninguna
-- fila y no daba error. El reloj quedaba en la última vez que hubo un
-- administrador, e Inicio avisaba «el stock puede no estar
-- actualizado» con las PC sincronizando bien (visto el 04/12: Mostrador
-- 1 con 712 sincronizaciones en un día y el reloj del día anterior).
--
-- Ahora corre como dueña de la base, con frenos: sólo un usuario
-- activo, y sólo toca el reloj y el último error de la terminal que se
-- informa, si está activa.
--
-- Lo que ve la tienda no cambia (decidido el 04/12): un «parcial» sigue
-- dejando el último error en blanco, como antes. Su mensaje, si viene,
-- queda sólo en la bitácora `sincronizacion`.
-- ═══════════════════════════════════════════════════════════════

create or replace function public.registrar_sincronizacion(
  p_terminal_id          uuid,
  p_direccion            text,
  p_desde_cursor         timestamptz default null,
  p_registros_enviados   integer default 0,
  p_registros_recibidos  integer default 0,
  p_duplicados_ignorados integer default 0,
  p_duracion_ms          integer default null,
  p_resultado            text default 'ok',
  p_error_mensaje        text default null
)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := now();
begin
  if not app.es_usuario_activo() then
    raise exception 'No tenés permiso para informar sincronizaciones.';
  end if;

  if not exists (
    select 1 from public.terminal t
    where t.id = p_terminal_id and t.activo and t.eliminado_en is null
  ) then
    raise exception 'La terminal no existe o está dada de baja.';
  end if;

  insert into public.sincronizacion (
    terminal_id, direccion, desde_cursor, hasta_cursor,
    registros_enviados, registros_recibidos, duplicados_ignorados,
    duracion_ms, resultado, error_mensaje
  ) values (
    p_terminal_id, p_direccion, p_desde_cursor, v_ahora,
    p_registros_enviados, p_registros_recibidos, p_duplicados_ignorados,
    p_duracion_ms, p_resultado, left(p_error_mensaje, 500)
  );

  -- Sólo avanza el reloj si salió bien: si falló, el próximo intento
  -- tiene que volver a traer lo mismo.
  if p_resultado = 'ok' then
    update public.terminal
    set ultima_sincronizacion = v_ahora,
        ultimo_error_sync     = null
    where id = p_terminal_id;
  elsif p_resultado = 'parcial' then
    update public.terminal
    set ultimo_error_sync = null
    where id = p_terminal_id;
  else
    update public.terminal
    set ultimo_error_sync = left(p_error_mensaje, 500)
    where id = p_terminal_id;
  end if;

  return v_ahora;
end;
$$;

comment on function public.registrar_sincronizacion is
  'Asienta una sincronizacion y devuelve el cursor del servidor. Solo avanza el reloj de la terminal si el resultado fue ok. Corre como duena (cualquier usuario activo puede informar su sincronizacion).';

revoke all on function public.registrar_sincronizacion(
  uuid, text, timestamptz, integer, integer, integer, integer, text, text) from public, anon;
grant execute on function public.registrar_sincronizacion(
  uuid, text, timestamptz, integer, integer, integer, integer, text, text) to authenticated;
