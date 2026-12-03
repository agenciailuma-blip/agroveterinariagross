/*
  ─────────────────────────────────────────────────────────────
  Promos · Trivia con cartas (03/12)

  Una sección nueva, Promos, donde se irán sumando juegos para la gente
  (la primera vez, un evento). La primera es la trivia: un enlace
  público donde la persona deja sus datos y los de su mascota, responde
  unas preguntas (sí o no, o una entre varias) y al final da vuelta una
  carta —o raspa una tarjeta— que siempre da premio.

  Spec: docs/specs/2026-12-03 Promos - Trivia con cartas.md

  ─── EL ENLACE PÚBLICO NO TOCA LAS TABLAS ───

  Sin sesión no se lee ni se escribe ninguna tabla. Hay tres funciones
  para anon:
    · promo_trivia_publica   entrega la trivia activa por su dirección.
    · promo_trivia_consultar dice si ese WhatsApp ya jugó (y su premio).
    · promo_trivia_participar guarda la participación y da el código.
  Una participación por WhatsApp en cada trivia: si repite (con el mismo
  nombre), recibe su premio de antes. Las respuestas correctas viajan con la trivia (siempre
  se gana, no hay nada que ganar haciendo trampa); los aciertos que se
  guardan los recalcula la base.

  ─── EL PERMISO ───

  «promos.administrar»: ver y editar las trivias, ver participantes y
  marcar premios entregados. Sólo Administrador; se da desde Roles.
  ─────────────────────────────────────────────────────────────
*/

insert into public.permiso (clave, grupo, descripcion, orden) values
  ('promos.administrar', 'Promos', 'Armar trivias y otras promos, ver quién participó y entregar premios', 580)
on conflict (clave) do nothing;

insert into public.rol_permiso (rol_id, permiso_clave)
select r.id, 'promos.administrar'
from public.rol r
where r.nombre = 'Administrador' and r.eliminado_en is null
on conflict do nothing;

-- ── Las trivias ────────────────────────────────────────────────
create table public.promo_trivia (
  id              uuid primary key default gen_random_uuid(),
  -- La dirección pública: /promo/<slug>.
  slug            text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and length(slug) between 3 and 60),
  nombre          text not null check (length(btrim(nombre)) between 1 and 120),
  estado          text not null default 'borrador' check (estado in ('borrador', 'activa', 'cerrada')),
  titulo          text not null default '' check (length(titulo) <= 120),
  texto           text not null default '' check (length(texto) <= 1000),
  final           text not null default 'cartas' check (final in ('cartas', 'raspadita')),
  premio          text not null default 'Muestra gratis' check (length(btrim(premio)) between 1 and 80),
  retiro          text not null default '' check (length(retiro) <= 300),
  -- Dirección pública de la imagen de la cara de la carta (depósito «promos»).
  imagen_cara     text check (imagen_cara is null or length(imagen_cara) <= 500),
  /*
    Las preguntas, en orden. Cada una:
      { tipo: 'si_no' | 'opciones', texto, opciones: [texto…] (sólo
        'opciones', de 2 a 6), correcta: índice (en 'si_no', 0 = Sí y
        1 = No), acierto: explicación, error: explicación }
    Las valida guardar_promo_trivia.
  */
  preguntas       jsonb not null default '[]'::jsonb check (jsonb_typeof(preguntas) = 'array'),
  creado_en       timestamptz not null default now(),
  creado_por      uuid references public.usuario(id),
  actualizado_en  timestamptz not null default now(),
  actualizado_por uuid references public.usuario(id)
);

comment on table public.promo_trivia is
  'Trivia de Promos: datos de la persona, preguntas y una carta o raspadita con premio. Se juega en /promo/<slug>.';

-- ── Quién participó ────────────────────────────────────────────
create table public.promo_participacion (
  id              uuid primary key default gen_random_uuid(),
  trivia_id       uuid not null references public.promo_trivia(id),
  nombre          text not null check (length(btrim(nombre)) between 1 and 80),
  localidad       text not null check (length(btrim(localidad)) between 1 and 80),
  -- Sólo dígitos, sin 54, 9 ni 0 adelante (ver app.promo_whatsapp).
  whatsapp        text not null check (whatsapp ~ '^[0-9]{6,15}$'),
  mascota         text not null check (mascota in ('perro', 'gato', 'otro')),
  edad            text not null check (edad in ('cachorro', 'adulto', 'senior')),
  respuestas      jsonb not null default '[]'::jsonb,
  aciertos        integer not null default 0 check (aciertos >= 0),
  preguntas       integer not null default 0 check (preguntas >= 0),
  codigo          text not null unique check (codigo ~ '^GROSS-[A-Z0-9]{6}$'),
  premio          text not null,
  consentimiento  boolean not null check (consentimiento),
  -- Huella (md5) de la dirección de internet de origen, sólo para frenar envíos en masa.
  origen          text,
  creado_en       timestamptz not null default now(),
  entregado_en    timestamptz,
  entregado_por   uuid references public.usuario(id),
  unique (trivia_id, whatsapp)
);

create index promo_participacion_trivia_idx on public.promo_participacion (trivia_id, creado_en desc);
create index promo_participacion_origen_idx on public.promo_participacion (trivia_id, origen, creado_en desc) where origen is not null;

comment on table public.promo_participacion is
  'Una persona que jugó una trivia de Promos: sus datos, los de su mascota, los aciertos y el código del premio.';

alter table public.promo_trivia enable row level security;
alter table public.promo_participacion enable row level security;

create policy promo_trivia_select on public.promo_trivia
  for select to authenticated using ((select app.tiene_permiso('promos.administrar')));
create policy promo_participacion_select on public.promo_participacion
  for select to authenticated using ((select app.tiene_permiso('promos.administrar')));

revoke all on public.promo_trivia, public.promo_participacion from anon;
revoke insert, update, delete, truncate on public.promo_trivia, public.promo_participacion from authenticated;
grant select on public.promo_trivia, public.promo_participacion to authenticated;

/*
  Lo interno de la promo, que nadie lee desde afuera: la sal de la huella
  del origen (así la columna origen no se puede revertir a la IP) y los
  intentos que no guardan nada (consultar, o repetir un WhatsApp), para
  ponerles tope igual que a las participaciones.
*/
create table app.promo_sal (
  id  integer primary key default 1 check (id = 1),
  sal text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
insert into app.promo_sal default values on conflict (id) do nothing;
create table app.promo_intento (
  origen    text not null,
  creado_en timestamptz not null default now()
);
create index promo_intento_origen on app.promo_intento (origen, creado_en);
revoke all on app.promo_sal, app.promo_intento from public, anon, authenticated;

-- ── La imagen de la cara de la carta ───────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('promos', 'promos', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy promos_imagen_subir on storage.objects
  for insert to authenticated
  with check (bucket_id = 'promos' and app.tiene_permiso('promos.administrar'));
create policy promos_imagen_cambiar on storage.objects
  for update to authenticated
  using (bucket_id = 'promos' and app.tiene_permiso('promos.administrar'));
create policy promos_imagen_borrar on storage.objects
  for delete to authenticated
  using (bucket_id = 'promos' and app.tiene_permiso('promos.administrar'));

-- ── Ayudantes ──────────────────────────────────────────────────
/*
  El WhatsApp como se compara: sólo dígitos, sin el 54 del país, el 9 de
  celular ni el 0 de larga distancia. «+54 9 3755 123456», «03755
  123456» y «3755123456» son la misma persona. El 15 no se puede sacar
  sin saber la característica: la pantalla pide escribirlo sin el 15.
*/
create or replace function app.promo_whatsapp(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select regexp_replace(
           regexp_replace(
             regexp_replace(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '^54', ''),
           '^9', ''),
         '^0', '');
$$;

/* Las preguntas como las ve el participante (con la correcta: siempre se gana). */
create or replace function app.promo_trivia_json(t public.promo_trivia)
returns json
language sql
stable
set search_path = ''
as $$
  select json_build_object(
    'slug', t.slug,
    'estado', t.estado,
    'titulo', t.titulo,
    'texto', t.texto,
    'final', t.final,
    'premio', t.premio,
    'retiro', t.retiro,
    'imagen_cara', t.imagen_cara,
    'preguntas', t.preguntas
  );
$$;

/*
  ¿Es la misma persona? Se compara el primer nombre, sin mayúsculas ni
  acentos: «Ana», «ana maría» y «ANA» coinciden. Con el WhatsApp solo
  cualquiera podría ver el código de otro.
*/
create or replace function app.promo_mismo_nombre(a text, b text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select split_part(translate(lower(btrim(coalesce(a, ''))), 'áéíóúüñàèìòù', 'aeiouunaeiou'), ' ', 1)
       = split_part(translate(lower(btrim(coalesce(b, ''))), 'áéíóúüñàèìòù', 'aeiouunaeiou'), ' ', 1)
     and btrim(coalesce(a, '')) <> '';
$$;

/* La huella de la dirección de internet del pedido (no se guarda la dirección). */
create or replace function app.promo_origen()
returns text
language plpgsql
stable
set search_path = ''
as $$
declare
  v_cabeceras json;
  v_ip text;
begin
  begin
    v_cabeceras := current_setting('request.headers', true)::json;
  exception when others then
    return null;
  end;
  -- cf-connecting-ip lo pone el proxy; de x-forwarded-for sirve sólo el
  -- último valor (el que agrega el proxy), los anteriores los escribe el cliente.
  v_ip := coalesce(
    nullif(btrim(v_cabeceras->>'cf-connecting-ip'), ''),
    btrim(regexp_replace(coalesce(v_cabeceras->>'x-forwarded-for', ''), '^.*,', ''))
  );
  if coalesce(v_ip, '') = '' then
    return null;
  end if;
  return md5((select sal from app.promo_sal where id = 1) || v_ip);
end;
$$;

revoke all on function app.promo_mismo_nombre(text, text) from public, anon;
revoke all on function app.promo_origen() from public, anon;
revoke all on function app.promo_whatsapp(text) from public, anon;
revoke all on function app.promo_trivia_json(public.promo_trivia) from public, anon;

/*
  Tope para lo que no guarda una participación (consultar, o repetir un
  WhatsApp): 30 cada 10 minutos por origen. Así no se puede probar número
  por número quién jugó.
*/
create or replace function app.promo_contar_intento()
returns void
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_origen text := app.promo_origen();
begin
  if v_origen is null then
    return;
  end if;
  delete from app.promo_intento where creado_en < now() - interval '1 day';
  if (select count(*) from app.promo_intento
      where origen = v_origen and creado_en > now() - interval '10 minutes') >= 30 then
    raise exception 'Demasiados intentos desde esta conexión. Probá de nuevo en unos minutos.';
  end if;
  insert into app.promo_intento (origen) values (v_origen);
end;
$$;
revoke all on function app.promo_contar_intento() from public, anon;

-- ── Guardar una trivia (desde el sistema) ──────────────────────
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
    coalesce(nullif(left(btrim(coalesce(p->>'premio', '')), 80), ''), 'Muestra gratis'),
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

-- ── Marcar un premio entregado (o deshacerlo) ──────────────────
create or replace function public.promo_premio_entregado(p_id uuid, p_entregado boolean)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_resultado public.promo_participacion;
begin
  if not app.tiene_permiso('promos.administrar') then
    raise exception 'No tenés permiso para entregar premios.';
  end if;
  update public.promo_participacion
  set entregado_en  = case when p_entregado then coalesce(entregado_en, now()) end,
      entregado_por = case when p_entregado then coalesce(entregado_por, app.usuario_actual_id()) end
  where id = p_id
  returning * into v_resultado;
  if v_resultado.id is null then
    raise exception 'No se encontró esa participación.';
  end if;
  return row_to_json(v_resultado);
end;
$$;

-- ── Lo público ─────────────────────────────────────────────────
/* La trivia por su dirección. Sólo la activa; una cerrada avisa que terminó. */
create or replace function public.promo_trivia_publica(p_slug text)
returns json
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_trivia public.promo_trivia;
begin
  select * into v_trivia from public.promo_trivia
  where slug = lower(btrim(coalesce(p_slug, ''))) and estado in ('activa', 'cerrada');
  if v_trivia.id is null then
    return null;
  end if;
  if v_trivia.estado = 'cerrada' then
    return json_build_object('estado', 'cerrada', 'titulo', v_trivia.titulo);
  end if;
  return app.promo_trivia_json(v_trivia);
end;
$$;

/*
  ¿Ese WhatsApp ya jugó? Sólo contesta si además coincide el nombre: así
  nadie saca el código de otro (ni sabe si otro jugó) con su número.
  Devuelve el premio, nada de sus datos.
*/
create or replace function public.promo_trivia_consultar(p_slug text, p_whatsapp text, p_nombre text)
returns json
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_p public.promo_participacion;
begin
  perform app.promo_contar_intento();
  select pp.* into v_p
  from public.promo_participacion pp
  join public.promo_trivia t on t.id = pp.trivia_id
  where t.slug = lower(btrim(coalesce(p_slug, ''))) and t.estado = 'activa'
    and pp.whatsapp = app.promo_whatsapp(p_whatsapp);
  if v_p.id is null then
    return null;
  end if;
  -- Otro nombre con el mismo WhatsApp (un celular compartido): se avisa
  -- ya en los datos, antes de jugar, y sin darle el código ajeno.
  if not app.promo_mismo_nombre(v_p.nombre, p_nombre) then
    raise exception 'Este WhatsApp ya participó. Si sos vos, acercate al stand.';
  end if;
  return json_build_object('codigo', v_p.codigo, 'premio', v_p.premio, 'ya_participaste', true);
end;
$$;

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
  if coalesce(p->>'consentimiento', '') <> 'true' then
    raise exception 'Para participar hace falta aceptar el aviso.';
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
      trivia_id, nombre, localidad, whatsapp, mascota, edad, respuestas, aciertos, preguntas,
      codigo, premio, consentimiento, origen
    ) values (
      v_trivia.id, v_nombre, v_localidad, v_whatsapp, p->>'mascota', p->>'edad', v_respuestas,
      v_aciertos, v_total, v_codigo, v_trivia.premio, true, v_origen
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

revoke all on function public.guardar_promo_trivia(uuid, jsonb),
                       public.promo_premio_entregado(uuid, boolean)
  from public, anon;
grant execute on function public.guardar_promo_trivia(uuid, jsonb),
                          public.promo_premio_entregado(uuid, boolean)
  to authenticated, service_role;

revoke all on function public.promo_trivia_publica(text),
                       public.promo_trivia_consultar(text, text, text),
                       public.promo_trivia_participar(text, jsonb)
  from public;
grant execute on function public.promo_trivia_publica(text),
                          public.promo_trivia_consultar(text, text, text),
                          public.promo_trivia_participar(text, jsonb)
  to anon, authenticated, service_role;
