/*
  ─────────────────────────────────────────────────────────────
  Mails de novedades: recordatorio de reposición, reseña y baja

  Primera etapa del plan de mails de marketing (docs/specs/2026-11-30
  Mails de novedades - reposición y reseña.md): lo que el sistema ya sabe,
  sin esperar a la tienda.

    reposicion  «se te está por terminar»: entre 5 días antes y 2 después
                de la fecha en que se le termina lo que compró, si no lo
                volvió a comprar.
    resena      «¿cómo te fue?»: entre 7 y 14 días después de la compra,
                con el enlace a las reseñas. Uno cada 90 días.

  Las reglas que no se negocian:
    - Arranca apagado (novedades.activo = false). Y con el envío general
      apagado (correo.envio_activo) tampoco sale.
    - Quien se dio de baja no recibe más. La baja no toca los mails del
      pedido ni la factura: esos son parte de la compra.
    - Un mail de novedades cada 3 días por persona; hasta 50 por vuelta y
      40 por día (el correo es el mismo de las facturas).
    - Los productos con receta y los fitosanitarios no se promocionan.
    - Los clientes mayoristas no reciben estos mails.
    - Las ventanas de días hacen que, al prenderlo, no salga todo lo
      viejo de golpe.

  Como los avisos del pedido: la base anota en una cola (mail_novedad) y
  le avisa a la función mails-novedades, que manda lo pendiente con su
  propia clave del Vault. La baja la atiende la función baja-novedades
  con la clave al azar de cada contacto: el enlace no lleva la dirección.
  ─────────────────────────────────────────────────────────────
*/

-- ───────────────────────────────────────────────────────────────
-- Cada cuántos días se repone: por categoría, y el producto lo puede
-- cambiar. Vacío en los dos: sin recordatorio.
-- ───────────────────────────────────────────────────────────────
alter table public.categoria
  add column dias_reposicion integer
  constraint categoria_dias_reposicion_validos check (dias_reposicion between 1 and 730);

alter table public.producto
  add column dias_reposicion integer
  constraint producto_dias_reposicion_validos check (dias_reposicion between 1 and 730);

comment on column public.categoria.dias_reposicion is
  'Cada cuántos días se vuelve a comprar lo de esta categoría, para el mail «se te está por terminar». Vacío: sin recordatorio.';
comment on column public.producto.dias_reposicion is
  'Cada cuántos días se vuelve a comprar este producto. Vacío: el de su categoría.';

-- ───────────────────────────────────────────────────────────────
-- Los contactos: quién puede recibir novedades y quién se dio de baja
-- ───────────────────────────────────────────────────────────────
create table public.contacto_mail (
  email            text primary key check (email = lower(btrim(email)) and email <> ''),
  acepta_novedades boolean not null default true,
  origen           text not null default 'compra' check (origen in ('compra', 'tienda')),
  baja_en          timestamptz,
  baja_por         text check (baja_por in ('mail', 'tienda', 'local')),
  token            uuid not null unique default gen_random_uuid(),
  creado_en        timestamptz not null default now()
);

comment on table public.contacto_mail is
  'Las direcciones que reciben mails de novedades y las que se dieron de baja. El token arma el enlace de baja sin mostrar la dirección.';

alter table public.contacto_mail enable row level security;

create policy contacto_mail_ver on public.contacto_mail
  for select to authenticated
  using (app.tiene_permiso('configuracion.gestionar'));

revoke all on public.contacto_mail from anon, authenticated;
grant select (email, acepta_novedades, origen, baja_en, baja_por, creado_en) on public.contacto_mail to authenticated;

-- ───────────────────────────────────────────────────────────────
-- La cola de los mails de novedades
-- ───────────────────────────────────────────────────────────────
create table public.mail_novedad (
  id          uuid primary key default gen_random_uuid(),
  email       text not null references public.contacto_mail (email),
  tipo        text not null check (tipo in ('reposicion', 'resena')),
  productos   uuid[] not null default '{}',
  -- Qué compra lo motivó ('reposicion/<venta>/<producto>', 'resena/<venta>'):
  -- un motivo no vuelve a mandarse.
  motivos     text[] not null default '{}',
  estado      text not null default 'pendiente'
              check (estado in ('pendiente', 'enviando', 'enviado', 'error', 'descartado')),
  intentos    integer not null default 0,
  error       text,
  errores     integer not null default 0, -- veces que el correo lo rechazó: arma la clave de idempotencia
  referencia  text,
  creado_en   timestamptz not null default now(),
  intento_en  timestamptz,
  enviado_en  timestamptz
);

create index mail_novedad_por_email on public.mail_novedad (email, creado_en);
create index mail_novedad_por_motivo on public.mail_novedad using gin (motivos);
create index mail_novedad_por_salir on public.mail_novedad (creado_en)
  where estado in ('pendiente', 'enviando', 'error');

comment on table public.mail_novedad is
  'Los mails de novedades (reposición, reseña). Los arma app.planificar_mails_novedades y los manda la función mails-novedades.';

alter table public.mail_novedad enable row level security;

create policy mail_novedad_ver on public.mail_novedad
  for select to authenticated
  using (app.tiene_permiso('configuracion.gestionar'));

revoke all on public.mail_novedad from anon, authenticated;
grant select on public.mail_novedad to authenticated;

-- Un mail nuevo da de alta el contacto si no estaba (con la baja que tenga, si estaba).
create or replace function app.mail_novedad_alta_contacto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.contacto_mail (email) values (new.email) on conflict (email) do nothing;
  return new;
end;
$$;

create trigger mail_novedad_alta_contacto
  before insert on public.mail_novedad
  for each row
  execute function app.mail_novedad_alta_contacto();

-- ───────────────────────────────────────────────────────────────
-- La configuración: arranca apagado
-- ───────────────────────────────────────────────────────────────
insert into public.configuracion (clave, valor, grupo, descripcion) values
  ('novedades.activo', 'false'::jsonb, 'correo',
   'Si salen los mails de novedades (reposición y reseña). Los del pedido y la factura no dependen de esto.'),
  ('novedades.enlace_resena', '""'::jsonb, 'correo',
   'El enlace para dejar una reseña (Google). Vacío: no sale el mail de reseña.'),
  ('novedades.enlace_tienda', '""'::jsonb, 'correo',
   'El enlace de la tienda que va en el botón de los mails de novedades. Vacío: sin botón.'),
  ('correo.remitente_novedades', '""'::jsonb, 'correo',
   'Desde qué dirección salen los mails de novedades. Vacío: el remitente de siempre. Tiene que estar verificado en el correo.')
on conflict (clave) do nothing;

create or replace function app.novedades_activas()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.envio_de_mails_activo() and coalesce(
    (select c.valor = 'true'::jsonb or c.valor = '"true"'::jsonb
       from public.configuracion c
      where c.clave = 'novedades.activo'),
    false);
$$;

-- ───────────────────────────────────────────────────────────────
-- La clave con que la base llama a la función, en el Vault
-- ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mails_novedades_aviso') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'mails_novedades_aviso',
      'La clave con la que la base llama a la función mails-novedades.'
    );
  end if;
end;
$$;

create or replace function app.clave_mails_novedades()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'mails_novedades_aviso';
$$;

revoke all on function app.clave_mails_novedades() from public, anon, authenticated;

create or replace function app.avisar_mails_novedades()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://ywggnhoifhtoncnxrodh.supabase.co/functions/v1/mails-novedades',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-aviso', app.clave_mails_novedades()),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function app.avisar_mails_novedades() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Las compras de quien dejó su mail
--
-- Un pedido de la tienda entregado (con el mail del pedido) o una venta
-- cobrada a un cliente con mail (no mayorista). Una venta que salió de un
-- pedido de la tienda cuenta sólo por el pedido.
-- ───────────────────────────────────────────────────────────────
create or replace function app.compras_con_mail()
returns table (email text, venta_id uuid, fecha timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select x.email, x.venta_id, max(x.fecha)
  from (
    select lower(btrim(pt.email)) as email, pt.venta_id, pt.entregado_en as fecha
    from public.pedido_tienda pt
    left join public.venta v on v.id = pt.venta_id
    left join public.cliente c on c.id = v.cliente_id
    where pt.estado = 'entregado'
      and pt.entregado_en is not null
      and pt.venta_id is not null
      and nullif(btrim(pt.email), '') is not null
      and not coalesce(c.mayorista, false)
    union all
    select lower(btrim(c.email)), v.id, v.cobrada_en
    from public.venta v
    join public.cliente c on c.id = v.cliente_id
    where v.estado = 'cobrada'
      and v.cobrada_en is not null
      and not c.mayorista
      and c.eliminado_en is null
      and nullif(btrim(c.email), '') is not null
      and not exists (select 1 from public.pedido_tienda pt where pt.venta_id = v.id)
  ) x
  where x.fecha > now() - interval '2 years'
    and x.email ~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
    and not app.mail_de_prueba(x.email)
  group by x.email, x.venta_id;
$$;

revoke all on function app.compras_con_mail() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Armar lo que toca: corre cada hora en horario de comercio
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
  v_enlace     text;
  v_cupo       integer;
begin
  if not app.novedades_activas() then
    return 0;
  end if;

  -- Una vuelta a la vez.
  if not pg_try_advisory_xact_lock(hashtext('app.planificar_mails_novedades')) then
    return 0;
  end if;

  -- Hasta 40 por día: el servicio de correo es el mismo de las facturas y
  -- los pedidos, y las novedades no pueden gastarles el cupo diario.
  select 40 - count(*) into v_cupo
  from public.mail_novedad
  where estado <> 'descartado' and creado_en > now() - interval '1 day';
  if v_cupo <= 0 then
    return 0;
  end if;

  -- Reposición: lo que se le termina a cada uno, todo junto en un mail.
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
      -- Si lo volvió a comprar, ya lo tiene.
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
    where not exists (
            select 1 from public.contacto_mail k where k.email = v.email and not k.acepta_novedades)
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

  -- Reseña: sólo con el enlace cargado.
  select nullif(btrim(c.valor #>> '{}'), '') into v_enlace
  from public.configuracion c where c.clave = 'novedades.enlace_resena';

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
    where not exists (
            select 1 from public.contacto_mail k where k.email = u.email and not k.acepta_novedades)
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

  if v_reposicion + v_resena > 0 then
    perform app.avisar_mails_novedades();
  end if;

  return v_reposicion + v_resena;
end;
$$;

revoke all on function app.planificar_mails_novedades() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- La función toma lo que hay que mandar (como mails_pedidos_tomar)
-- ───────────────────────────────────────────────────────────────
create or replace function public.mails_novedades_tomar(p_clave text, p_limite integer default 10)
returns setof public.mail_novedad
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_clave is null or p_clave is distinct from app.clave_mails_novedades() then
    return;
  end if;

  update public.mail_novedad
  set estado = 'descartado', error = coalesce(error, 'No salió en un día.')
  where estado in ('pendiente', 'enviando', 'error')
    and creado_en < now() - interval '1 day';

  return query
  update public.mail_novedad m
  set estado = 'enviando', intentos = m.intentos + 1, intento_en = now()
  where m.id in (
    select x.id
    from public.mail_novedad x
    where x.estado = 'pendiente'
       or (x.estado in ('error', 'enviando')
           and x.intentos < 3
           and x.intento_en < now() - interval '10 minutes')
    order by x.creado_en
    limit greatest(1, least(p_limite, 50))
    for update skip locked
  )
  returning m.*;
end;
$$;

revoke all on function public.mails_novedades_tomar(text, integer) from public, anon, authenticated;
grant execute on function public.mails_novedades_tomar(text, integer) to service_role;

-- ───────────────────────────────────────────────────────────────
-- La baja, con la clave del enlace
--
-- Siempre responde lo mismo (exista o no la clave): la página de baja no
-- sirve para averiguar nada. Lo que estaba por salir a esa dirección se
-- descarta.
-- ───────────────────────────────────────────────────────────────
create or replace function public.novedades_baja(p_token uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_email text;
begin
  update public.contacto_mail
  set acepta_novedades = false, baja_en = now(), baja_por = 'mail'
  where token = p_token and acepta_novedades
  returning email into v_email;

  if v_email is not null then
    update public.mail_novedad
    set estado = 'descartado', error = 'Se dio de baja.'
    where email = v_email and estado in ('pendiente', 'error');
  end if;
end;
$$;

revoke all on function public.novedades_baja(uuid) from public, anon, authenticated;
grant execute on function public.novedades_baja(uuid) to service_role;

-- ───────────────────────────────────────────────────────────────
-- Las tareas: armar cada hora de 10 a 18 (13 a 21 UTC) y reintentar
-- cada 20 minutos lo que falló, sólo si hay algo.
-- ───────────────────────────────────────────────────────────────
select cron.unschedule(jobid) from cron.job
where jobname in ('mails-novedades-planificar', 'mails-novedades-reintento');

select cron.schedule(
  'mails-novedades-planificar',
  '0 13-21 * * *',
  $cron$ select app.planificar_mails_novedades(); $cron$
);

select cron.schedule(
  'mails-novedades-reintento',
  '*/20 13-22 * * *',
  $cron$
    select app.avisar_mails_novedades()
    where app.novedades_activas()
      and exists (
        select 1 from public.mail_novedad
        where estado in ('pendiente', 'enviando', 'error')
          and intentos < 3
          and creado_en > now() - interval '1 day'
      );
  $cron$
);
