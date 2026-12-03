/*
  Promos · Ajustes después de la primera prueba (03/12).

  1. El premio puede ir vacío: Gross lo escribe en la imagen de la cara.
     guardar_promo_trivia ya no cambia el vacío por «Muestra gratis».
  2. La aceptación de contacto deja de ser obligatoria: quien no tilda
     juega igual y queda con consentimiento = false (no contactarlo).
  3. Pantalla nueva: «¿Qué alimento le das?», una línea obligatoria
     (columna alimento; las participaciones de antes quedan vacías).
*/

alter table public.promo_trivia drop constraint if exists promo_trivia_premio_check;
alter table public.promo_trivia
  add constraint promo_trivia_premio_check check (length(premio) <= 80),
  alter column premio set default '';

create or replace function public.guardar_promo_trivia(p_id uuid, p jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_usuario   uuid := app.usuario_actual_id();
  v_slug      text := lower(btrim(coalesce(p->>'slug', '')));
  v_preguntas jsonb := coalesce(p->'preguntas', '[]'::jsonb);
  v_pregunta  jsonb;
  v_opciones  integer;
  v_correcta  integer;
  v_i         integer := 0;
  v_estado    text := coalesce(p->>'estado', 'borrador');
  v_resultado public.promo_trivia;
begin
  if not app.tiene_permiso('promos.administrar') then
    raise exception 'No tenés permiso para armar promos.';
  end if;
  if p_id is null then
    raise exception 'Falta el identificador de la trivia.';
  end if;
  if nullif(btrim(coalesce(p->>'nombre', '')), '') is null then
    raise exception 'Falta el nombre de la trivia.';
  end if;
  if v_slug !~ '^[a-z0-9]+(-[a-z0-9]+)*$' or length(v_slug) not between 3 and 60 then
    raise exception 'La dirección va en minúsculas, sin espacios ni acentos (por ejemplo «evento-diciembre»), de 3 a 60 letras.';
  end if;
  if exists (select 1 from public.promo_trivia where slug = v_slug and id <> p_id) then
    raise exception 'Ya hay otra trivia con la dirección «%».', v_slug;
  end if;
  if v_estado not in ('borrador', 'activa', 'cerrada') then
    raise exception 'Estado desconocido.';
  end if;
  if jsonb_typeof(v_preguntas) <> 'array' then
    raise exception 'Las preguntas no tienen el formato esperado.';
  end if;
  if jsonb_array_length(v_preguntas) > 30 then
    raise exception 'Son muchas preguntas: el máximo es 30.';
  end if;
  if v_estado = 'activa' and jsonb_array_length(v_preguntas) = 0 then
    raise exception 'Para activarla, cargá al menos una pregunta.';
  end if;

  for v_pregunta in select value from jsonb_array_elements(v_preguntas) loop
    v_i := v_i + 1;
    if nullif(btrim(coalesce(v_pregunta->>'texto', '')), '') is null then
      raise exception 'Le falta el texto a la pregunta %.', v_i;
    end if;
    if length(v_pregunta->>'texto') > 300
       or length(coalesce(v_pregunta->>'acierto', '')) > 600
       or length(coalesce(v_pregunta->>'error', '')) > 600 then
      raise exception 'La pregunta % es demasiado larga.', v_i;
    end if;
    begin
      v_correcta := (v_pregunta->>'correcta')::integer;
    exception when others then
      v_correcta := null;
    end;
    if v_pregunta->>'tipo' = 'si_no' then
      v_opciones := 2;
    elsif v_pregunta->>'tipo' = 'opciones' then
      if jsonb_typeof(v_pregunta->'opciones') <> 'array' then
        raise exception 'Le faltan las opciones a la pregunta %.', v_i;
      end if;
      v_opciones := jsonb_array_length(v_pregunta->'opciones');
      if v_opciones not between 2 and 6 then
        raise exception 'La pregunta % necesita entre 2 y 6 opciones.', v_i;
      end if;
      if exists (
        select 1 from jsonb_array_elements(v_pregunta->'opciones') o
        where jsonb_typeof(o) <> 'string' or btrim(o #>> '{}') = '' or length(o #>> '{}') > 150
      ) then
        raise exception 'Hay una opción vacía o muy larga en la pregunta %.', v_i;
      end if;
    else
      raise exception 'La pregunta % no tiene tipo.', v_i;
    end if;
    if v_correcta is null or v_correcta < 0 or v_correcta >= v_opciones then
      raise exception 'Marcá cuál es la respuesta correcta de la pregunta %.', v_i;
    end if;
  end loop;

  insert into public.promo_trivia as t (
    id, slug, nombre, estado, titulo, texto, final, premio, retiro, imagen_cara, preguntas,
    creado_por, actualizado_por
  ) values (
    p_id, v_slug, btrim(p->>'nombre'), v_estado,
    left(btrim(coalesce(p->>'titulo', '')), 120),
    left(btrim(coalesce(p->>'texto', '')), 1000),
    case when p->>'final' = 'raspadita' then 'raspadita' else 'cartas' end,
    left(btrim(coalesce(p->>'premio', '')), 80),
    left(btrim(coalesce(p->>'retiro', '')), 300),
    nullif(btrim(coalesce(p->>'imagen_cara', '')), ''),
    v_preguntas,
    v_usuario, v_usuario
  )
  on conflict (id) do update set
    slug = excluded.slug,
    nombre = excluded.nombre,
    estado = excluded.estado,
    titulo = excluded.titulo,
    texto = excluded.texto,
    final = excluded.final,
    premio = excluded.premio,
    retiro = excluded.retiro,
    imagen_cara = excluded.imagen_cara,
    preguntas = excluded.preguntas,
    actualizado_en = now(),
    actualizado_por = v_usuario
  returning t.* into v_resultado;

  return row_to_json(v_resultado);
end;
$$;

alter table public.promo_participacion drop constraint if exists promo_participacion_consentimiento_check;
comment on column public.promo_participacion.consentimiento is
  'Si aceptó que Gross lo contacte por WhatsApp. false: no contactarlo.';

alter table public.promo_participacion
  add column alimento text not null default '' check (length(alimento) <= 120);
comment on column public.promo_participacion.alimento is
  'Qué come hoy la mascota, como lo escribió la persona.';

create or replace function public.promo_trivia_participar(p_slug text, p jsonb)
returns json
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_trivia     public.promo_trivia;
  v_whatsapp   text := app.promo_whatsapp(p->>'whatsapp');
  v_nombre     text := btrim(coalesce(p->>'nombre', ''));
  v_localidad  text := btrim(coalesce(p->>'localidad', ''));
  v_alimento   text := btrim(coalesce(p->>'alimento', ''));
  v_contacto   boolean := coalesce(p->>'consentimiento', '') = 'true';
  v_respuestas jsonb := coalesce(p->'respuestas', '[]'::jsonb);
  v_existente  public.promo_participacion;
  v_aciertos   integer := 0;
  v_total      integer;
  v_codigo     text;
  v_letras     constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_origen     text := app.promo_origen();
  v_azar       bytea;
  v_intento    integer := 0;
  v_resp       integer;
  v_i          integer;
begin
  select * into v_trivia from public.promo_trivia
  where slug = lower(btrim(coalesce(p_slug, ''))) and estado = 'activa'
  for share;
  if v_trivia.id is null then
    raise exception 'Esta trivia ya no está disponible.';
  end if;

  if length(v_nombre) not between 1 and 80 then
    raise exception 'Escribí tu nombre.';
  end if;
  if length(v_localidad) not between 1 and 80 then
    raise exception 'Escribí tu localidad.';
  end if;
  -- Característica + número: 10 cifras justas (así «3755 15 123456» no
  -- entra como otro número). Uno de afuera viene con + y otro país.
  if v_whatsapp !~ '^[0-9]{10}$'
     and not (btrim(coalesce(p->>'whatsapp', '')) like '+%'
              and regexp_replace(p->>'whatsapp', '\D', '', 'g') !~ '^54'
              and v_whatsapp ~ '^[0-9]{8,15}$') then
    raise exception 'Revisá el número de WhatsApp: característica y número, sin el 15.';
  end if;
  if coalesce(p->>'mascota', '') not in ('perro', 'gato', 'otro') then
    raise exception 'Elegí tu mascota.';
  end if;
  if coalesce(p->>'edad', '') not in ('cachorro', 'adulto', 'senior') then
    raise exception 'Elegí la edad de tu mascota.';
  end if;
  if length(v_alimento) not between 1 and 120 then
    raise exception 'Contanos qué come tu mascota.';
  end if;

  /*
    Frenos contra envíos en masa con números inventados. Por origen:
    en un evento muchos teléfonos salen por el mismo wifi (y las
    compañías comparten direcciones), así que el tope es holgado
    (150 cada 10 minutos). El general es alto a propósito,
    para que nadie pueda trabar el juego de todos llenándolo.
  */
  if v_origen is not null and (
       select count(*) from public.promo_participacion
       where trivia_id = v_trivia.id and origen = v_origen and creado_en > now() - interval '10 minutes') >= 150 then
    raise exception 'Se enviaron muchas participaciones desde esta conexión. Probá de nuevo en unos minutos.';
  end if;
  if (select count(*) from public.promo_participacion
      where trivia_id = v_trivia.id and creado_en > now() - interval '1 minute') >= 300 then
    raise exception 'Hay mucha gente jugando: probá de nuevo en un minuto.';
  end if;

  -- Ya jugó: su premio de antes, si es la misma persona.
  select * into v_existente from public.promo_participacion
  where trivia_id = v_trivia.id and whatsapp = v_whatsapp;
  if v_existente.id is not null then
    perform app.promo_contar_intento();
    if not app.promo_mismo_nombre(v_existente.nombre, v_nombre) then
      raise exception 'Este WhatsApp ya participó. Si sos vos, acercate al stand.';
    end if;
    return json_build_object('codigo', v_existente.codigo, 'premio', v_existente.premio, 'ya_participaste', true);
  end if;

  v_total := jsonb_array_length(v_trivia.preguntas);
  if jsonb_typeof(v_respuestas) <> 'array' or jsonb_array_length(v_respuestas) <> v_total then
    raise exception 'Faltan respuestas. Volvé a abrir el enlace.';
  end if;
  for v_i in 0 .. v_total - 1 loop
    begin
      v_resp := (v_respuestas->>v_i)::integer;
    exception when others then
      v_resp := null;
    end;
    if v_resp is null then
      raise exception 'Faltan respuestas. Volvé a abrir el enlace.';
    end if;
    if v_resp = (v_trivia.preguntas->v_i->>'correcta')::integer then
      v_aciertos := v_aciertos + 1;
    end if;
  end loop;

  loop
    v_intento := v_intento + 1;
    -- Azar seguro: los bytes de un uuid nuevo (32 letras dividen 256: sin sesgo).
    v_azar := decode(replace(gen_random_uuid()::text, '-', ''), 'hex');
    select 'GROSS-' || string_agg(substr(v_letras, 1 + (get_byte(v_azar, i) % 32), 1), '' order by i)
    into v_codigo from generate_series(0, 5) as i;
    exit when not exists (select 1 from public.promo_participacion where codigo = v_codigo);
    if v_intento > 20 then
      raise exception 'No se pudo generar el código. Probá de nuevo.';
    end if;
  end loop;

  begin
    insert into public.promo_participacion (
      trivia_id, nombre, localidad, whatsapp, mascota, edad, alimento, respuestas, aciertos, preguntas,
      codigo, premio, consentimiento, origen
    ) values (
      v_trivia.id, v_nombre, v_localidad, v_whatsapp, p->>'mascota', p->>'edad', v_alimento, v_respuestas,
      v_aciertos, v_total, v_codigo, v_trivia.premio, v_contacto, v_origen
    );
  exception when unique_violation then
    -- Dos toques casi juntos del mismo WhatsApp: vale el primero.
    select * into v_existente from public.promo_participacion
    where trivia_id = v_trivia.id and whatsapp = v_whatsapp;
    if v_existente.id is null or not app.promo_mismo_nombre(v_existente.nombre, v_nombre) then
      raise exception 'Este WhatsApp ya participó. Si sos vos, acercate al stand.';
    end if;
    return json_build_object('codigo', v_existente.codigo, 'premio', v_existente.premio, 'ya_participaste', true);
  end;

  return json_build_object('codigo', v_codigo, 'premio', v_trivia.premio, 'ya_participaste', false);
end;
$$;
