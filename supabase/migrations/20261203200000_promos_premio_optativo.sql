/*
  Promos · El premio puede ir vacío (03/12).

  Gross pone el premio escrito en la imagen de la cara de la carta, así
  que el texto «Premio» pasa a ser optativo: vacío, la carta no lleva la
  franja y la pantalla final no dice «Te llevás». Lo único que cambia en
  guardar_promo_trivia es que ya no reemplaza el vacío por «Muestra gratis».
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
