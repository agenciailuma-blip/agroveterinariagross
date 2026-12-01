/*
  ─────────────────────────────────────────────────────────────
  Segunda etapa de los mails: lo que pide la tienda

  Spec: docs/specs/2026-12-01 Mails de la tienda - API de mails y eventos.md.
  La tienda ya tiene su parte hecha (01/12) y deja de mandar mails cuando
  esto responda. Nuevo en la API de la tienda (cada ruta es una de estas
  funciones, con la clave de la tienda como las demás):

    POST /mails                    api_tienda_mail
    POST /eventos/{tipo}           api_tienda_evento   (cuenta-nueva, carrito, producto-visto)
    POST /contactos/{baja|alta}    api_tienda_contacto
    GET  /contactos/{email}        api_tienda_contacto_estado
    GET  /transferencia            api_tienda_transferencia

  Los mails de cuenta (verificación, contraseña, arrepentimiento, compra
  programada) van por su propia cola, mail_cuenta, y su propia función,
  mails-cuenta: salen aunque las novedades estén apagadas y no llevan
  baja. El enlace que manda la tienda (un solo uso) se borra apenas sale
  el mail, o a la hora si no salió.

  Los de novedades (bienvenida, carrito abandonado, producto visto) usan
  la cola de la primera etapa (mail_novedad), con su interruptor, su baja
  y sus topes.
  ─────────────────────────────────────────────────────────────
*/

-- ───────────────────────────────────────────────────────────────
-- Configuración: el dominio de la tienda y los datos para transferir
-- ───────────────────────────────────────────────────────────────
insert into public.configuracion (clave, valor, grupo, descripcion) values
  ('tienda.dominio', '"homologacion.agroveterinariagross.com.ar"'::jsonb, 'tienda',
   'El dominio de la tienda: los enlaces de los mails de cuenta tienen que ser de acá, y el enlace de cada producto es https://<dominio>/producto/erp-<id>.'),
  ('transferencia.titular', '""'::jsonb, 'tienda', 'A nombre de quién está la cuenta para transferir.'),
  ('transferencia.cuit', '""'::jsonb, 'tienda', 'El CUIT de la cuenta para transferir.'),
  ('transferencia.alias', '""'::jsonb, 'tienda', 'El alias de la cuenta para transferir.'),
  ('novedades.cupon_bienvenida', '""'::jsonb, 'tienda',
   'El cupón de primera compra que va en la bienvenida. Lo crea la tienda; si el que manda no coincide con este, la bienvenida sale sin cupón.')
on conflict (clave) do nothing;

-- El alias y el CUIT se revisan también acá: van al checkout y a los mails.
alter table public.configuracion add constraint configuracion_transferencia_valida check (
  (clave <> 'transferencia.alias' or (valor #>> '{}') ~ '^([A-Za-z0-9.-]{6,20})?$')
  and (clave <> 'transferencia.cuit' or (valor #>> '{}') ~ '^(\d{2}-?\d{8}-?\d)?$')
  and (clave <> 'transferencia.titular' or length(valor #>> '{}') <= 80)
);

create or replace function app.config_texto(p_clave text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select btrim(c.valor #>> '{}') from public.configuracion c where c.clave = p_clave), '');
$$;

revoke all on function app.config_texto(text) from public, anon, authenticated;

-- Una dirección que vale la pena intentar, ya en minúsculas.
create or replace function app.mail_normalizado(p_mail text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when length(btrim(coalesce(p_mail, ''))) between 6 and 254
     and lower(btrim(p_mail)) ~ '^[^@[:space:],;<>"]+@[^@[:space:],;<>"]+\.[a-z]{2,}$'
    then lower(btrim(p_mail))
  end;
$$;

revoke all on function app.mail_normalizado(text) from public, anon, authenticated;

-- Un enlace del dominio de la tienda (https, ese dominio exacto).
create or replace function app.enlace_de_la_tienda(p_enlace text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.config_texto('tienda.dominio') <> ''
     and length(coalesce(p_enlace, '')) <= 2000
     and coalesce(p_enlace, '') ~ ('^https://' || regexp_replace(app.config_texto('tienda.dominio'), '([.\-])', '\\\1', 'g')
                                    || '(/[^[:space:]"<>'']*)?$');
$$;

revoke all on function app.enlace_de_la_tienda(text) from public, anon, authenticated;

-- El canal de la tienda online (para los productos de los mails).
create or replace function app.canal_de_la_tienda()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id from public.canal c
  where c.tipo = 'tienda' and c.activo and c.eliminado_en is null
  order by c.creado_en limit 1;
$$;

revoke all on function app.canal_de_la_tienda() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Los mails de cuenta
-- ───────────────────────────────────────────────────────────────
create table public.mail_cuenta (
  id          uuid primary key default gen_random_uuid(),
  canal_id    uuid not null references public.canal (id),
  id_tienda   text,          -- el id que manda la tienda: el mismo dos veces sale una
  tipo        text not null check (tipo in ('verificacion', 'contrasena', 'arrepentimiento',
                                            'arrepentimiento_estado', 'compra_programada')),
  email       text not null,
  nombre      text,
  enlace      text,          -- se borra al salir el mail, o a la hora
  datos       jsonb not null default '{}',
  estado      text not null default 'pendiente'
              check (estado in ('pendiente', 'enviando', 'enviado', 'error', 'descartado')),
  intentos    integer not null default 0,
  error       text,
  errores     integer not null default 0,
  referencia  text,
  creado_en   timestamptz not null default now(),
  intento_en  timestamptz,
  enviado_en  timestamptz,
  unique (canal_id, id_tienda)
);

create index mail_cuenta_por_email on public.mail_cuenta (email, tipo, creado_en);
create index mail_cuenta_por_salir on public.mail_cuenta (creado_en)
  where estado in ('pendiente', 'enviando', 'error');

comment on table public.mail_cuenta is
  'Los mails de cuenta que pide la tienda (POST /mails). Los manda la función mails-cuenta; el enlace se borra al salir.';

alter table public.mail_cuenta enable row level security;

create policy mail_cuenta_ver on public.mail_cuenta
  for select to authenticated
  using (app.tiene_permiso('configuracion.gestionar'));

revoke all on public.mail_cuenta from anon, authenticated;
-- El enlace no se ve desde la app.
grant select (id, tipo, email, estado, intentos, error, referencia, creado_en, enviado_en)
  on public.mail_cuenta to authenticated;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mails_cuenta_aviso') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'mails_cuenta_aviso',
      'La clave con la que la base llama a la función mails-cuenta.'
    );
  end if;
end;
$$;

create or replace function app.clave_mails_cuenta()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'mails_cuenta_aviso';
$$;

revoke all on function app.clave_mails_cuenta() from public, anon, authenticated;

create or replace function app.avisar_mails_cuenta()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://ywggnhoifhtoncnxrodh.supabase.co/functions/v1/mails-cuenta',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-aviso', app.clave_mails_cuenta()),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function app.avisar_mails_cuenta() from public, anon, authenticated;

-- Texto corto y limpio de lo que manda la tienda.
create or replace function app.texto_corto(p_valor text, p_largo integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(btrim(regexp_replace(coalesce(p_valor, ''), '[[:cntrl:]<>]', '', 'g')), p_largo), '');
$$;

-- Sólo letras, espacios, apóstrofo y guion: un nombre o un estado no trae puntos, números ni direcciones.
create or replace function app.solo_letras(p_valor text, p_largo integer)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(left(btrim(regexp_replace(
    regexp_replace(coalesce(p_valor, ''), '[^A-Za-zÁÉÍÓÚÜÑáéíóúüñ'' -]', '', 'g'),
    ' {2,}', ' ', 'g')), p_largo), '');
$$;

revoke all on function app.texto_corto(text, integer) from public, anon, authenticated;
revoke all on function app.solo_letras(text, integer) from public, anon, authenticated;

/*
  POST /mails. Responde el id del mail. Topes: 5 por dirección y por tipo
  por día, y 60 por hora en total: una clave filtrada no sirve para
  llenarle la casilla a nadie con la marca del local.
*/
create or replace function public.api_tienda_mail(p_clave text, p_mail jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canal   uuid;
  v_tipo    text := btrim(coalesce(p_mail ->> 'tipo', ''));
  v_email   text := app.mail_normalizado(p_mail ->> 'email');
  v_enlace  text := nullif(btrim(coalesce(p_mail ->> 'enlace', '')), '');
  v_id_t    text := app.texto_corto(p_mail ->> 'id', 100);
  v_datos   jsonb := '{}';
  v_crudo   jsonb := coalesce(p_mail -> 'datos', '{}');
  v_id      uuid;
  v_estado  text := 'pendiente';
  v_codigo  text;
  v_pedido  text;
  v_fecha   text;
begin
  v_canal := app.canal_de_la_clave(p_clave);

  if jsonb_typeof(p_mail) is distinct from 'object' then
    raise exception using errcode = 'PT400', message = 'datos_invalidos';
  end if;
  if v_tipo not in ('verificacion', 'contrasena', 'arrepentimiento', 'arrepentimiento_estado', 'compra_programada') then
    raise exception using errcode = 'PT400', message = 'tipo_invalido';
  end if;
  if v_email is null then
    raise exception using errcode = 'PT400', message = 'email_invalido';
  end if;
  if v_enlace is null and v_tipo in ('verificacion', 'contrasena', 'compra_programada') then
    raise exception using errcode = 'PT400', message = 'falta_enlace';
  end if;
  if v_enlace is not null and not app.enlace_de_la_tienda(v_enlace) then
    raise exception using errcode = 'PT400', message = 'enlace_invalido';
  end if;
  if jsonb_typeof(v_crudo) is distinct from 'object' then
    raise exception using errcode = 'PT400', message = 'datos_invalidos';
  end if;

  -- El mismo id de la tienda: el mismo mail, no otro.
  if v_id_t is not null then
    select m.id into v_id from public.mail_cuenta m where m.canal_id = v_canal and m.id_tienda = v_id_t;
    if v_id is not null then
      return json_build_object('id', v_id);
    end if;
  end if;

  /*
    Lo que viene como texto va en un mail con la marca del local: sólo el
    formato que corresponde a cada dato, para que una clave filtrada no
    pueda escribir «transferí a…» ni una dirección web en el cuerpo.
  */
  v_codigo := nullif(btrim(coalesce(v_crudo ->> 'codigo', '')), '');
  if v_codigo is not null and v_codigo !~ '^[A-Za-z0-9-]{1,20}$' then
    raise exception using errcode = 'PT400', message = 'datos_invalidos';
  end if;
  v_pedido := nullif(btrim(coalesce(v_crudo ->> 'pedido', '')), '');
  if v_pedido is not null and v_pedido !~ '^[A-Za-z0-9_-]{1,60}$' then
    raise exception using errcode = 'PT400', message = 'datos_invalidos';
  end if;
  v_fecha := nullif(btrim(coalesce(v_crudo ->> 'fecha', '')), '');
  if v_fecha is not null then
    if v_fecha !~ '^\d{4}-\d{2}-\d{2}' then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    begin
      v_fecha := to_char(left(v_fecha, 10)::date, 'DD/MM/YYYY');
    exception when others then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end;
  end if;
  -- El arrepentimiento es de una compra de esa misma dirección.
  if v_tipo in ('arrepentimiento', 'arrepentimiento_estado') then
    if v_pedido is null then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    if not exists (select 1 from public.pedido_tienda pt
                   where pt.canal_id = v_canal and pt.numero_externo = v_pedido
                     and lower(btrim(pt.email)) = v_email) then
      raise exception using errcode = 'PT404', message = 'pedido_desconocido';
    end if;
  end if;

  -- Los topes se cuentan de a uno: dos pedidos a la vez no se pasan juntos.
  perform pg_advisory_xact_lock(hashtext('public.api_tienda_mail'));
  if (select count(*) from public.mail_cuenta m
      where m.email = v_email and m.tipo = v_tipo and m.creado_en > now() - interval '1 day') >= 5
     or (select count(*) from public.mail_cuenta m
         where m.email = v_email and m.creado_en > now() - interval '1 day') >= 8
     or (select count(*) from public.mail_cuenta m where m.creado_en > now() - interval '1 hour') >= 60
     or (select count(*) from public.mail_cuenta m where m.creado_en > now() - interval '1 day') >= 300 then
    raise exception using errcode = 'PT429', message = 'demasiados_mails';
  end if;

  -- Sólo los datos que usa cada mail. El estado y el nombre, sólo letras.
  v_datos := jsonb_strip_nulls(jsonb_build_object(
    'codigo', v_codigo,
    'pedido', v_pedido,
    'estado', app.solo_letras(v_crudo ->> 'estado', 40),
    'fecha',  v_fecha
  ));

  -- Las direcciones de prueba no reciben (rebotan y bajan la reputación del remitente).
  if app.mail_de_prueba(v_email) then
    v_estado := 'descartado';
  end if;

  insert into public.mail_cuenta (canal_id, id_tienda, tipo, email, nombre, enlace, datos, estado, error)
  values (v_canal, v_id_t, v_tipo, v_email, app.solo_letras(p_mail ->> 'nombre', 60), v_enlace, v_datos,
          v_estado, case when v_estado = 'descartado' then 'Dirección de prueba.' end)
  on conflict (canal_id, id_tienda) do nothing
  returning id into v_id;

  if v_id is null then
    select m.id into v_id from public.mail_cuenta m where m.canal_id = v_canal and m.id_tienda = v_id_t;
  elsif v_estado = 'pendiente' then
    perform app.avisar_mails_cuenta();
  end if;

  return json_build_object('id', v_id);
end;
$$;

revoke all on function public.api_tienda_mail(text, jsonb) from public, authenticated;
grant execute on function public.api_tienda_mail(text, jsonb) to anon;

create or replace function public.mails_cuenta_tomar(p_clave text, p_limite integer default 10)
returns setof public.mail_cuenta
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_clave is null or p_clave is distinct from app.clave_mails_cuenta() then
    return;
  end if;

  -- Lo que no salió en una hora ya no sirve (los enlaces vencen): se descarta y se borra el enlace.
  update public.mail_cuenta
  set estado = case when estado = 'enviado' then estado else 'descartado' end,
      error = case when estado = 'enviado' then error else coalesce(error, 'No salió en una hora.') end,
      enlace = null
  where enlace is not null and creado_en < now() - interval '1 hour';

  update public.mail_cuenta
  set estado = 'descartado', error = coalesce(error, 'No salió en una hora.')
  where estado in ('pendiente', 'enviando', 'error') and creado_en < now() - interval '1 hour';

  return query
  update public.mail_cuenta m
  set estado = 'enviando', intentos = m.intentos + 1, intento_en = now()
  where m.id in (
    select x.id from public.mail_cuenta x
    where x.estado = 'pendiente'
       or (x.estado in ('error', 'enviando') and x.intentos < 3 and x.intento_en < now() - interval '2 minutes')
    order by x.creado_en
    limit greatest(1, least(p_limite, 50))
    for update skip locked
  )
  returning m.*;
end;
$$;

revoke all on function public.mails_cuenta_tomar(text, integer) from public, anon, authenticated;
grant execute on function public.mails_cuenta_tomar(text, integer) to service_role;

-- ───────────────────────────────────────────────────────────────
-- Las novedades nuevas: bienvenida, carrito y producto visto
-- ───────────────────────────────────────────────────────────────

-- Cuándo y por dónde dijo que sí (la prueba del consentimiento).
alter table public.contacto_mail
  add column alta_en timestamptz,
  add column alta_por text check (alta_por in ('compra', 'tienda'));

alter table public.mail_novedad drop constraint mail_novedad_tipo_check;
alter table public.mail_novedad add constraint mail_novedad_tipo_check
  check (tipo in ('reposicion', 'resena', 'bienvenida', 'bienvenida_2', 'carrito', 'visto'));
alter table public.mail_novedad add column datos jsonb not null default '{}';

-- Una sola bienvenida por dirección, aunque lleguen dos cuentas nuevas a la vez.
create unique index mail_novedad_una_bienvenida on public.mail_novedad (email) where tipo = 'bienvenida';

create table public.carrito_tienda (
  canal_id       uuid not null references public.canal (id),
  carrito        text not null,
  email          text not null,
  productos      jsonb not null,
  enlace         text,
  actualizado_en timestamptz not null default now(),
  etapa          integer not null default 0,   -- recordatorios ya armados (0, 1, 2)
  etapa_en       timestamptz,                  -- cuándo se armó el último
  primary key (canal_id, carrito)
);

create index carrito_tienda_por_etapa on public.carrito_tienda (etapa, actualizado_en);

create table public.producto_visto (
  email       text not null,
  producto_id uuid not null references public.producto (id),
  visto_en    timestamptz not null default now(),
  primary key (email, producto_id)
);

alter table public.carrito_tienda enable row level security;
alter table public.producto_visto enable row level security;
revoke all on public.carrito_tienda from anon, authenticated;
revoke all on public.producto_visto from anon, authenticated;

comment on table public.carrito_tienda is
  'El último carrito de cada comprador con mail que acepta novedades (POST /eventos/carrito), para el recordatorio de carrito abandonado.';
comment on table public.producto_visto is
  'Lo último que miró cada comprador que acepta novedades (POST /eventos/producto-visto). Se borra a los 30 días.';

-- Los productos que pueden ir en un mail: publicados en la tienda, con stock,
-- y que se pueden promocionar.
create or replace function app.productos_promocionables()
returns table (producto_id uuid)
language sql
stable
security definer
set search_path = ''
as $$
  select pc.producto_id
  from app.productos_de_canal(app.canal_de_la_tienda()) pc
  join public.producto p on p.id = pc.producto_id
  left join public.canal_producto cp on cp.canal_id = app.canal_de_la_tienda() and cp.producto_id = p.id
  where pc.motivo is null
    and coalesce(pc.stock, 0) > 0
    and not coalesce(cp.solo_consultar, false)
    and not p.requiere_receta
    and not p.es_fitosanitario;
$$;

revoke all on function app.productos_promocionables() from public, anon, authenticated;

-- ¿Puede recibir novedades? (Si no está en la lista, sí: compró o se suscribió.)
create or replace function app.acepta_novedades(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select k.acepta_novedades from public.contacto_mail k where k.email = p_email), true);
$$;

revoke all on function app.acepta_novedades(text) from public, anon, authenticated;

-- Dijo que sí y no se dio de baja: lo que hace falta para guardar lo que mira y su carrito.
create or replace function app.suscripto(p_email text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.contacto_mail k where k.email = p_email and k.acepta_novedades);
$$;

revoke all on function app.suscripto(text) from public, anon, authenticated;

/*
  El sí que llega de la tienda. No pisa una baja hecha desde el enlace
  del mail o en el local: esa la decidió la persona por un camino que
  la tienda no ve, y vuelve sólo por ese mismo camino. Devuelve si
  quedó aceptando.
*/
create or replace function app.alta_desde_la_tienda(p_email text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_acepta boolean;
begin
  insert into public.contacto_mail (email, origen, acepta_novedades, alta_en, alta_por)
  values (p_email, 'tienda', true, now(), 'tienda')
  on conflict (email) do update
    set acepta_novedades = true, baja_en = null, baja_por = null,
        alta_en = case when contacto_mail.acepta_novedades then contacto_mail.alta_en else now() end,
        alta_por = case when contacto_mail.acepta_novedades then contacto_mail.alta_por else 'tienda' end
    where contacto_mail.acepta_novedades or contacto_mail.baja_por is null or contacto_mail.baja_por = 'tienda'
  returning acepta_novedades into v_acepta;
  return coalesce(v_acepta, false);
end;
$$;

revoke all on function app.alta_desde_la_tienda(text) from public, anon, authenticated;

-- La baja que llega de la tienda: si ya estaba de baja, queda como estaba.
create or replace function app.baja_desde_la_tienda(p_email text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.contacto_mail (email, origen, acepta_novedades, baja_en, baja_por)
  values (p_email, 'tienda', false, now(), 'tienda')
  on conflict (email) do update
    set acepta_novedades = false,
        baja_en = case when contacto_mail.acepta_novedades then now() else contacto_mail.baja_en end,
        baja_por = case when contacto_mail.acepta_novedades then 'tienda' else contacto_mail.baja_por end;
  update public.mail_novedad set estado = 'descartado', error = 'Se dio de baja.'
  where email = p_email and estado in ('pendiente', 'error');
  delete from public.carrito_tienda where email = p_email;
  delete from public.producto_visto where email = p_email;
end;
$$;

revoke all on function app.baja_desde_la_tienda(text) from public, anon, authenticated;

-- Altas desde la tienda en la última hora: con una clave filtrada no se llena la lista.
create or replace function app.frenar_altas_de_la_tienda()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.contacto_mail k
      where k.alta_por = 'tienda' and k.alta_en > now() - interval '1 hour') >= 200 then
    raise exception using errcode = 'PT429', message = 'demasiados_mails';
  end if;
end;
$$;

revoke all on function app.frenar_altas_de_la_tienda() from public, anon, authenticated;

-- Los productos de un carrito: sólo ids de productos que existen y cantidades positivas.
create or replace function app.productos_del_evento(p_lista jsonb)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'cantidad', s.cantidad) order by s.n), '[]')
  from (
    select n, lower(x ->> 'id') as id,
           case when (x ->> 'cantidad') ~ '^[0-9]{1,6}(\.[0-9]{1,3})?$' then (x ->> 'cantidad')::numeric end as cantidad
    from jsonb_array_elements(case when jsonb_typeof(p_lista) = 'array' then p_lista else '[]' end)
         with ordinality as e(x, n)
    where n <= 50
  ) s
  join public.producto p
    on s.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
   and p.id = (case when s.id ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then s.id end)::uuid
  where s.cantidad > 0;
$$;

revoke all on function app.productos_del_evento(jsonb) from public, anon, authenticated;

/*
  POST /eventos/{tipo}. Responde { "ok": true } aunque no corresponda
  mandar nada (apagado, dado de baja): para la tienda el evento llegó.
*/
create or replace function public.api_tienda_evento(p_clave text, p_tipo text, p_evento jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_canal     uuid;
  v_email     text := app.mail_normalizado(p_evento ->> 'email');
  v_acepta    boolean;
  v_cupon     text;
  v_carrito   text;
  v_enlace    text;
  v_productos jsonb;
  v_producto  uuid;
begin
  v_canal := app.canal_de_la_clave(p_clave);

  if jsonb_typeof(p_evento) is distinct from 'object' then
    raise exception using errcode = 'PT400', message = 'datos_invalidos';
  end if;
  if v_email is null then
    raise exception using errcode = 'PT400', message = 'email_invalido';
  end if;

  if p_tipo = 'cuenta-nueva' then
    if coalesce(p_evento ->> 'origen', 'registro') not in ('registro', 'suscripcion') then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    -- El sí tiene que venir dicho: no se presume.
    if jsonb_typeof(p_evento -> 'acepta_novedades') is distinct from 'boolean' then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    v_acepta := (p_evento ->> 'acepta_novedades')::boolean;
    v_cupon := nullif(btrim(coalesce(p_evento ->> 'cupon', '')), '');
    if v_cupon is not null and v_cupon !~ '^[A-Za-z0-9_-]{1,40}$' then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    -- Sólo el cupón cargado en el sistema: uno inventado no llega al mostrador con la marca del local.
    if v_cupon is not null and upper(v_cupon) <> upper(app.config_texto('novedades.cupon_bienvenida')) then
      v_cupon := null;
    end if;

    if not v_acepta then
      perform app.baja_desde_la_tienda(v_email);
    else
      perform app.frenar_altas_de_la_tienda();
      v_acepta := app.alta_desde_la_tienda(v_email);
    end if;

    -- La bienvenida, con su tope: hasta 20 por hora y dentro del cupo diario de novedades.
    if v_acepta and app.novedades_activas() and not app.mail_de_prueba(v_email)
       and (select count(*) from public.mail_novedad m
            where m.tipo = 'bienvenida' and m.creado_en > now() - interval '1 hour') < 20
       and (select count(*) from public.mail_novedad m
            where m.estado <> 'descartado' and m.creado_en > now() - interval '1 day') < 40 then
      insert into public.mail_novedad (email, tipo, motivos, datos)
      values (v_email, 'bienvenida', array['bienvenida/' || v_email],
              jsonb_strip_nulls(jsonb_build_object('cupon', v_cupon)))
      on conflict (email) where tipo = 'bienvenida' do nothing;
      if found then
        perform app.avisar_mails_novedades();
      end if;
    end if;

  elsif p_tipo in ('carrito', 'producto-visto')
        and (not app.suscripto(v_email) or app.mail_de_prueba(v_email)) then
    -- Sólo de quien dijo que sí (la tienda igual no debería mandarlo).
    null;

  elsif p_tipo = 'carrito' then
    v_carrito := app.texto_corto(p_evento ->> 'carrito', 100);
    v_enlace := nullif(btrim(coalesce(p_evento ->> 'enlace', '')), '');
    if v_carrito is null or jsonb_typeof(p_evento -> 'productos') is distinct from 'array' then
      raise exception using errcode = 'PT400', message = 'datos_invalidos';
    end if;
    if v_enlace is not null and not app.enlace_de_la_tienda(v_enlace) then
      raise exception using errcode = 'PT400', message = 'enlace_invalido';
    end if;
    v_productos := app.productos_del_evento(p_evento -> 'productos');

    if jsonb_array_length(v_productos) = 0 then
      delete from public.carrito_tienda where canal_id = v_canal and carrito = v_carrito;
    else
      insert into public.carrito_tienda (canal_id, carrito, email, productos, enlace)
      values (v_canal, v_carrito, v_email, v_productos, v_enlace)
      on conflict (canal_id, carrito) do update
        set email = excluded.email,
            enlace = excluded.enlace,
            -- Si cambió lo que hay adentro, los recordatorios vuelven a empezar.
            etapa = case when carrito_tienda.productos = excluded.productos then carrito_tienda.etapa else 0 end,
            etapa_en = case when carrito_tienda.productos = excluded.productos then carrito_tienda.etapa_en end,
            actualizado_en = case when carrito_tienda.productos = excluded.productos then carrito_tienda.actualizado_en else now() end,
            productos = excluded.productos;
    end if;

  elsif p_tipo = 'producto-visto' then
    if lower(coalesce(p_evento ->> 'producto', '')) !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception using errcode = 'PT400', message = 'producto_desconocido';
    end if;
    v_producto := lower(p_evento ->> 'producto')::uuid;
    if not exists (select 1 from public.producto p where p.id = v_producto) then
      raise exception using errcode = 'PT400', message = 'producto_desconocido';
    end if;
    insert into public.producto_visto (email, producto_id) values (v_email, v_producto)
    on conflict (email, producto_id) do update set visto_en = now();

  else
    raise exception using errcode = 'PT400', message = 'tipo_invalido';
  end if;

  return json_build_object('ok', true);
end;
$$;

revoke all on function public.api_tienda_evento(text, text, jsonb) from public, authenticated;
grant execute on function public.api_tienda_evento(text, text, jsonb) to anon;

-- POST /contactos/baja y /contactos/alta.
create or replace function public.api_tienda_contacto(p_clave text, p_accion text, p_contacto jsonb)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := app.mail_normalizado(p_contacto ->> 'email');
begin
  perform app.canal_de_la_clave(p_clave);
  if v_email is null then
    raise exception using errcode = 'PT400', message = 'email_invalido';
  end if;

  if p_accion = 'baja' then
    perform app.baja_desde_la_tienda(v_email);
    return json_build_object('email', v_email, 'acepta_novedades', false);
  elsif p_accion = 'alta' then
    perform app.frenar_altas_de_la_tienda();
    -- Si se había dado de baja desde el mail o en el local, sigue de baja: contesta false.
    return json_build_object('email', v_email, 'acepta_novedades', app.alta_desde_la_tienda(v_email));
  else
    raise exception using errcode = 'PT400', message = 'tipo_invalido';
  end if;
end;
$$;

revoke all on function public.api_tienda_contacto(text, text, jsonb) from public, authenticated;
grant execute on function public.api_tienda_contacto(text, text, jsonb) to anon;

-- GET /contactos/{email}.
create or replace function public.api_tienda_contacto_estado(p_clave text, p_email text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text := app.mail_normalizado(p_email);
begin
  perform app.canal_de_la_clave(p_clave);
  if v_email is null then
    raise exception using errcode = 'PT400', message = 'email_invalido';
  end if;
  return json_build_object('email', v_email, 'acepta_novedades', app.acepta_novedades(v_email));
end;
$$;

revoke all on function public.api_tienda_contacto_estado(text, text) from public, authenticated;
grant execute on function public.api_tienda_contacto_estado(text, text) to anon;

-- GET /transferencia: los datos para transferir, los mismos que van en el mail.
create or replace function public.api_tienda_transferencia(p_clave text)
returns json
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.canal_de_la_clave(p_clave);
  return json_build_object(
    'titular', nullif(app.config_texto('transferencia.titular'), ''),
    'cuit',    nullif(app.config_texto('transferencia.cuit'), ''),
    'alias',   nullif(app.config_texto('transferencia.alias'), ''));
end;
$$;

revoke all on function public.api_tienda_transferencia(text) from public, authenticated;
grant execute on function public.api_tienda_transferencia(text) to anon;

-- ───────────────────────────────────────────────────────────────
-- Los productos de un mail de novedades, para la función: nombre, foto
-- y enlace a la tienda, sólo los que se pueden promocionar, en el orden
-- pedido.
-- ───────────────────────────────────────────────────────────────
create or replace function public.mails_novedades_productos(p_ids uuid[])
returns json
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(json_agg(json_build_object(
           'id', p.id,
           'nombre', btrim(coalesce(nullif(btrim(p.nombre_publico), ''), p.nombre_interno)),
           'imagen', (select app.config_texto('tienda.url_imagenes') || pi.ruta
                        from public.producto_imagen pi
                       where pi.producto_id = p.id and pi.eliminado_en is null
                       order by pi.orden, pi.creado_en limit 1),
           'enlace', case when app.config_texto('tienda.dominio') <> ''
                          then 'https://' || app.config_texto('tienda.dominio') || '/producto/erp-' || p.id end)
         order by array_position(p_ids, p.id)), '[]'::json)
  from public.producto p
  where p.id = any (p_ids)
    and p.id in (select producto_id from app.productos_promocionables());
$$;

revoke all on function public.mails_novedades_productos(uuid[]) from public, anon, authenticated;
grant execute on function public.mails_novedades_productos(uuid[]) to service_role;

-- ───────────────────────────────────────────────────────────────
-- El planificador, con los flujos nuevos
--
-- Corre cada 15 minutos de 9 a 21: un carrito abandonado a las 3 horas
-- no puede esperar a la vuelta de la hora. Reposición y reseña no
-- cambian (sus motivos no se repiten).
-- ───────────────────────────────────────────────────────────────
create or replace function app.planificar_mails_novedades()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reposicion integer := 0;
  v_resena     integer := 0;
  v_otros      integer := 0;
  v_n          integer := 0;
  v_enlace     text;
  v_cupo       integer;
begin
  -- Lo viejo se borra aunque las novedades estén apagadas: lo visto, al mes; los carritos, a la semana.
  delete from public.producto_visto where visto_en < now() - interval '30 days';
  delete from public.carrito_tienda where actualizado_en < now() - interval '7 days';
  -- Los mails de cuenta se guardan 90 días; los de novedades, poco más de un año (lo que
  -- dura la ventana más larga de reposición, para no repetir un recordatorio).
  delete from public.mail_cuenta where creado_en < now() - interval '90 days';
  delete from public.mail_novedad where creado_en < now() - interval '400 days';

  if not app.novedades_activas() then
    return 0;
  end if;

  if not pg_try_advisory_xact_lock(hashtext('app.planificar_mails_novedades')) then
    return 0;
  end if;

  -- Hasta 40 por día: el servicio de correo es el mismo de las facturas y los pedidos.
  select 40 - count(*) into v_cupo
  from public.mail_novedad
  where estado <> 'descartado' and creado_en > now() - interval '1 day';
  if v_cupo <= 0 then
    return 0;
  end if;

  -- Carrito abandonado, segundo recordatorio: unas 20 horas después de que salió el primero.
  -- No lo frena el tope de 3 días, que ya lo ocupó el primero del mismo carrito.
  with candidatos as (
    select * from (
      select distinct on (c.email) c.canal_id, c.carrito, c.email, c.productos, c.enlace, c.actualizado_en
      from public.carrito_tienda c
      where c.etapa = 1
        and c.etapa_en < now() - interval '20 hours'
        and app.acepta_novedades(c.email)
        and exists (select 1 from public.mail_novedad m
                    where m.motivos @> array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/1']
                      and m.estado = 'enviado' and m.enviado_en < now() - interval '20 hours')
        and not exists (select 1 from public.pedido_tienda pt
                        where lower(btrim(pt.email)) = c.email and pt.recibido_en > c.actualizado_en)
      order by c.email, c.actualizado_en desc
    ) x
    order by x.actualizado_en
    limit v_cupo
  ), anotados as (
    insert into public.mail_novedad (email, tipo, productos, motivos, datos)
    select c.email, 'carrito',
           array(select (x ->> 'id')::uuid from jsonb_array_elements(c.productos) x),
           array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/2'],
           jsonb_strip_nulls(jsonb_build_object('etapa', 2, 'enlace', c.enlace))
    from candidatos c
    where not exists (select 1 from public.mail_novedad m
                      where m.motivos @> array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/2'])
    returning email
  )
  update public.carrito_tienda c set etapa = 2, etapa_en = now()
  from candidatos k
  where c.canal_id = k.canal_id and c.carrito = k.carrito;
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- Carrito abandonado, primero (a las 3 horas sin cambios). Uno por dirección por vuelta.
  with candidatos as (
    select * from (
      select distinct on (c.email) c.canal_id, c.carrito, c.email, c.productos, c.enlace, c.actualizado_en
      from public.carrito_tienda c
      where c.etapa = 0
        and c.actualizado_en < now() - interval '3 hours'
        and app.acepta_novedades(c.email)
        and not exists (select 1 from public.pedido_tienda pt
                        where lower(btrim(pt.email)) = c.email and pt.recibido_en > c.actualizado_en)
        and not exists (select 1 from public.mail_novedad m
                        where m.email = c.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      order by c.email, c.actualizado_en desc
    ) x
    order by x.actualizado_en
    limit greatest(v_cupo - v_otros, 0)
  ), anotados as (
    insert into public.mail_novedad (email, tipo, productos, motivos, datos)
    select c.email, 'carrito',
           array(select (x ->> 'id')::uuid from jsonb_array_elements(c.productos) x),
           array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/1'],
           jsonb_strip_nulls(jsonb_build_object('etapa', 1, 'enlace', c.enlace))
    from candidatos c
    returning email
  )
  update public.carrito_tienda c set etapa = 1, etapa_en = now()
  from candidatos k
  where c.canal_id = k.canal_id and c.carrito = k.carrito;
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- Segunda bienvenida: a los 3 días de la primera, si no compró. Con destacados.
  insert into public.mail_novedad (email, tipo, productos, motivos)
  select b.email, 'bienvenida_2',
         array(
           select vl.producto_id
           from public.venta_linea vl
           join public.venta v on v.id = vl.venta_id
           where v.estado = 'cobrada' and v.cobrada_en > now() - interval '30 days'
             and vl.producto_id in (select producto_id from app.productos_promocionables())
           group by vl.producto_id
           order by count(distinct v.id) desc, sum(vl.cantidad) desc
           limit 4),
         array['bienvenida_2/' || b.email]
  from public.mail_novedad b
  where b.tipo = 'bienvenida' and b.estado = 'enviado'
    and b.enviado_en between now() - interval '5 days' and now() - interval '3 days'
    and app.acepta_novedades(b.email)
    and not exists (select 1 from public.mail_novedad m where m.motivos @> array['bienvenida_2/' || b.email])
    and not exists (select 1 from app.compras_con_mail() c where c.email = b.email and c.fecha > b.enviado_en)
    and not exists (select 1 from public.pedido_tienda pt
                    where lower(btrim(pt.email)) = b.email and pt.recibido_en > b.enviado_en)
    and not exists (select 1 from public.mail_novedad m
                    where m.email = b.email and m.id <> b.id and m.estado <> 'descartado'
                      and m.creado_en > now() - interval '3 days')
  limit greatest(v_cupo - v_otros, 0);
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- ¿Seguís interesado? Lo que miró hace 1 a 3 días y no compró; uno por semana por persona.
  with vistos as (
    select distinct on (pv.email) pv.email, pv.producto_id
    from public.producto_visto pv
    where pv.visto_en between now() - interval '3 days' and now() - interval '1 day'
      and pv.producto_id in (select producto_id from app.productos_promocionables())
      and app.acepta_novedades(pv.email)
      and not exists (select 1 from public.carrito_tienda c where c.email = pv.email)
      and not exists (select 1 from public.pedido_tienda pt
                      where lower(btrim(pt.email)) = pv.email and pt.recibido_en > pv.visto_en)
    order by pv.email, pv.visto_en desc
  )
  insert into public.mail_novedad (email, tipo, productos, motivos)
  select v.email, 'visto', array[v.producto_id], array['visto/' || v.email || '/' || v.producto_id]
  from vistos v
  where not exists (select 1 from public.mail_novedad m
                    where m.email = v.email and m.tipo = 'visto' and m.creado_en > now() - interval '7 days')
    and not exists (select 1 from public.mail_novedad m
                    where m.email = v.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
    and not exists (select 1 from public.mail_novedad m
                    where m.motivos @> array['visto/' || v.email || '/' || v.producto_id]
                      and m.creado_en > now() - interval '30 days')
  limit greatest(v_cupo - v_otros, 0);
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  v_cupo := v_cupo - v_otros;

  -- Reposición y reseña, como en la primera etapa.
  if v_cupo > 0 then
    with compras as (
      select * from app.compras_con_mail()
    ),
    lineas as (
      select c.email, c.venta_id, c.fecha, vl.producto_id,
             coalesce(p.dias_reposicion, cat.dias_reposicion) as dias
      from compras c
      join public.venta_linea vl on vl.venta_id = c.venta_id
      join public.producto p on p.id = vl.producto_id
      left join public.categoria cat on cat.id = p.categoria_id
      where vl.cantidad > 0
        and p.activo
        and p.eliminado_en is null
        and not p.requiere_receta
        and not p.es_fitosanitario
        and coalesce(p.dias_reposicion, cat.dias_reposicion) is not null
    ),
    vencen as (
      select l.email, l.producto_id, 'reposicion/' || l.venta_id || '/' || l.producto_id as motivo
      from lineas l
      where now() between l.fecha + make_interval(days => greatest(l.dias - 5, l.dias / 2))
                      and l.fecha + make_interval(days => l.dias + 2)
        and not exists (
          select 1 from lineas l2
          where l2.email = l.email and l2.producto_id = l.producto_id and l2.fecha > l.fecha)
        and not exists (
          select 1 from public.mail_novedad m
          where m.motivos @> array['reposicion/' || l.venta_id || '/' || l.producto_id])
    ),
    por_persona as (
      select v.email, array_agg(distinct v.producto_id) as productos, array_agg(v.motivo) as motivos
      from vencen v
      where app.acepta_novedades(v.email)
        and not exists (
              select 1 from public.mail_novedad m
              where m.email = v.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      group by v.email
      order by v.email
      limit least(50, v_cupo)
    )
    insert into public.mail_novedad (email, tipo, productos, motivos)
    select email, 'reposicion', productos, motivos from por_persona;
    get diagnostics v_reposicion = row_count;
  end if;

  v_enlace := nullif(app.config_texto('novedades.enlace_resena'), '');

  if v_enlace is not null and v_reposicion < least(50, v_cupo) then
    with ultima as (
      select distinct on (c.email) c.email, c.venta_id
      from app.compras_con_mail() c
      where c.fecha between now() - interval '14 days' and now() - interval '7 days'
      order by c.email, c.fecha desc
    )
    insert into public.mail_novedad (email, tipo, motivos)
    select u.email, 'resena', array['resena/' || u.venta_id]
    from ultima u
    where app.acepta_novedades(u.email)
      and not exists (
            select 1 from public.mail_novedad m
            where m.email = u.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      and not exists (
            select 1 from public.mail_novedad m
            where m.email = u.email and m.tipo = 'resena' and m.estado <> 'descartado'
              and m.creado_en > now() - interval '90 days')
      and not exists (
            select 1 from public.mail_novedad m where m.motivos @> array['resena/' || u.venta_id])
    order by u.email
    limit least(50, v_cupo) - v_reposicion;
    get diagnostics v_resena = row_count;
  end if;

  if v_reposicion + v_resena + v_otros > 0 then
    perform app.avisar_mails_novedades();
  end if;

  return v_reposicion + v_resena + v_otros;
end;
$$;

revoke all on function app.planificar_mails_novedades() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Las tareas
-- ───────────────────────────────────────────────────────────────
select cron.unschedule(jobid) from cron.job
where jobname in ('mails-novedades-planificar', 'mails-cuenta-reintento');

select cron.schedule(
  'mails-novedades-planificar',
  '*/15 12-23 * * *',
  $cron$ select app.planificar_mails_novedades(); $cron$
);

-- Los de cuenta: reintento cada 2 minutos, sólo si hay algo; y se borran
-- los enlaces que quedaron.
select cron.schedule(
  'mails-cuenta-reintento',
  '*/2 * * * *',
  $cron$
    update public.mail_cuenta set enlace = null
    where enlace is not null and creado_en < now() - interval '1 hour';
    select app.avisar_mails_cuenta()
    where exists (
      select 1 from public.mail_cuenta
      where estado in ('pendiente', 'enviando', 'error')
        and intentos < 3
        and creado_en > now() - interval '1 hour'
    );
  $cron$
);
