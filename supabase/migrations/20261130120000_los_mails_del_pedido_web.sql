/*
  ─────────────────────────────────────────────────────────────
  Los mails de los pedidos de la tienda, todos desde el sistema

  Decidido con Gross el 27/11: la tienda es sólo el punto de contacto y
  todo mail al comprador lo manda el sistema. Hasta acá el sistema
  mandaba sólo la factura.

  Cuatro avisos más, uno por cada paso del pedido:
    recibido   apenas entra el pedido
    listo      al quedar preparado, si es para retirar
    salio      al entregarse, si es con envío
    cancelado  al cancelarse (si pagó en la web, el mail dice cuánto vuelve)

  Lo dispara la base y no la pantalla: el pedido cambia de estado desde
  Pedidos web, desde la caja (anular la venta) o desde la API de la tienda,
  y así anda con la versión que ya tienen las PC. Cada aviso queda anotado
  en pedido_tienda_mail —uno por tipo y por pedido, así no sale dos veces—
  y la base le avisa a la función mails-pedidos, que manda lo pendiente.

  La función no recibe datos de quien la llama: toma lo pendiente de esta
  tabla, y sólo si la llamada trae la clave que la base guarda en el
  Vault (mails_pedidos_aviso). Llamarla de más no manda nada de más.

  El saludo no lleva nombre: el cliente de un pedido se reconoce por el
  documento, y quien escribe el documento de otro no tiene que enterarse
  de cómo se llama. Por lo mismo, a una dirección le salen hasta 3
  «recibimos tu pedido» por día: la tienda no se usa para mandar mails
  con la marca del local a cualquiera.

  Si el servicio de correo no lo toma, se reintenta cada 10 minutos, hasta
  3 veces. Lo que no salió en un día se descarta: un «está listo» de ayer
  ya no sirve.
  ─────────────────────────────────────────────────────────────
*/

create table public.pedido_tienda_mail (
  id           uuid primary key default gen_random_uuid(),
  pedido_id    uuid not null references public.pedido_tienda (id),
  tipo         text not null check (tipo in ('recibido', 'listo', 'salio', 'cancelado')),
  destinatario text not null,
  estado       text not null default 'pendiente'
               check (estado in ('pendiente', 'enviando', 'enviado', 'error', 'descartado')),
  intentos     integer not null default 0,
  error        text,
  errores      integer not null default 0, -- veces que el correo lo rechazó: arma la clave de idempotencia
  referencia   text,
  creado_en    timestamptz not null default now(),
  intento_en   timestamptz,
  enviado_en   timestamptz,
  unique (pedido_id, tipo)
);

create index pedido_tienda_mail_por_destinatario on public.pedido_tienda_mail (lower(destinatario), creado_en);

create index pedido_tienda_mail_por_salir on public.pedido_tienda_mail (creado_en)
  where estado in ('pendiente', 'enviando', 'error');

comment on table public.pedido_tienda_mail is
  'Los avisos por mail al comprador de un pedido de la tienda: uno por tipo y por pedido. Los anota la base y los manda la función mails-pedidos.';

alter table public.pedido_tienda_mail enable row level security;

-- Lo ve quien atiende los pedidos; nadie lo escribe desde la app.
create policy pedido_tienda_mail_ver on public.pedido_tienda_mail
  for select to authenticated
  using (app.tiene_permiso('tienda.pedidos'));

revoke all on public.pedido_tienda_mail from anon, authenticated;
grant select on public.pedido_tienda_mail to authenticated;

-- ───────────────────────────────────────────────────────────────
-- La clave que la base le pasa a la función, en el Vault
-- ───────────────────────────────────────────────────────────────
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'mails_pedidos_aviso') then
    perform vault.create_secret(
      replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
      'mails_pedidos_aviso',
      'La clave con la que la base llama a la función mails-pedidos.'
    );
  end if;
end;
$$;

create or replace function app.clave_mails_pedidos()
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'mails_pedidos_aviso';
$$;

revoke all on function app.clave_mails_pedidos() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Avisarle a la función que hay mails para mandar
--
-- net.http_post se encola y sale recién cuando la transacción se
-- confirma: si el cambio del pedido se deshace, no sale nada.
-- ───────────────────────────────────────────────────────────────
create or replace function app.avisar_mails_pedidos()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform net.http_post(
    url := 'https://ywggnhoifhtoncnxrodh.supabase.co/functions/v1/mails-pedidos',
    body := '{}'::jsonb,
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-aviso', app.clave_mails_pedidos()),
    timeout_milliseconds := 30000
  );
end;
$$;

revoke all on function app.avisar_mails_pedidos() from public, anon, authenticated;

-- ───────────────────────────────────────────────────────────────
-- Una dirección de prueba no recibe mails: los pedidos de prueba de la
-- tienda y de la pasarela de pago vienen con direcciones que rebotan, y
-- cada rebote le baja la reputación al remitente del local.
-- ───────────────────────────────────────────────────────────────
create or replace function app.mail_de_prueba(p_mail text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select lower(btrim(p_mail)) ~ '@(.+\.)?(example\.(com|org|net)|testuser\.com)$'
      or lower(btrim(p_mail)) ~ '\.(test|example|invalid|localhost)$';
$$;

-- ───────────────────────────────────────────────────────────────
-- El pedido cambia: se anota el aviso que le toca
-- ───────────────────────────────────────────────────────────────
create or replace function app.pedido_tienda_anota_su_mail()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_tipo text;
  v_mail text := nullif(btrim(new.email), '');
begin
  if tg_op = 'INSERT' then
    v_tipo := 'recibido';
  elsif new.estado is distinct from old.estado then
    v_tipo := case
      when new.estado = 'preparado' and new.entrega = 'retira' then 'listo'
      when new.estado = 'entregado' and new.entrega = 'envio' then 'salio'
      when new.estado = 'cancelado' then 'cancelado'
    end;
  end if;

  if v_tipo is null or v_mail is null or app.mail_de_prueba(v_mail)
     or not app.envio_de_mails_activo() then
    return null;
  end if;

  -- Hasta 3 «recibimos tu pedido» por dirección y por día.
  if v_tipo = 'recibido' and (
       select count(*) from public.pedido_tienda_mail m
       where lower(m.destinatario) = lower(v_mail)
         and m.tipo = 'recibido'
         and m.creado_en > now() - interval '1 day') >= 3 then
    return null;
  end if;

  -- Un mail nunca frena el pedido: si algo de esto falla, el pedido
  -- entra o cambia igual, sin aviso.
  begin
    insert into public.pedido_tienda_mail (pedido_id, tipo, destinatario)
    values (new.id, v_tipo, v_mail)
    on conflict (pedido_id, tipo) do nothing;

    if found then
      perform app.avisar_mails_pedidos();
    end if;
  exception when others then
    raise warning 'pedido_tienda_anota_su_mail (%): %', new.id, sqlerrm;
  end;

  return null;
end;
$$;

create trigger pedido_tienda_anota_su_mail
  after insert or update of estado on public.pedido_tienda
  for each row
  execute function app.pedido_tienda_anota_su_mail();

-- ───────────────────────────────────────────────────────────────
-- La función toma lo que hay que mandar
--
-- Lo marca «enviando» al tomarlo (skip locked): si llegan dos avisos
-- juntos, cada mail lo toma uno solo. Uno que quedó «enviando» más de
-- 10 minutos (la función se cortó) vuelve a tomarse.
-- ───────────────────────────────────────────────────────────────
create or replace function public.mails_pedidos_tomar(p_clave text, p_limite integer default 10)
returns setof public.pedido_tienda_mail
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Sin la clave de la base, no se toma nada.
  if p_clave is null or p_clave is distinct from app.clave_mails_pedidos() then
    return;
  end if;

  update public.pedido_tienda_mail
  set estado = 'descartado', error = coalesce(error, 'No salió en un día.')
  where estado in ('pendiente', 'enviando', 'error')
    and creado_en < now() - interval '1 day';

  return query
  update public.pedido_tienda_mail m
  set estado = 'enviando', intentos = m.intentos + 1, intento_en = now()
  where m.id in (
    select x.id
    from public.pedido_tienda_mail x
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

revoke all on function public.mails_pedidos_tomar(text, integer) from public, anon, authenticated;
grant execute on function public.mails_pedidos_tomar(text, integer) to service_role;

-- ───────────────────────────────────────────────────────────────
-- Los reintentos: cada 10 minutos, y sólo llama si hay algo para
-- reintentar (no gasta una llamada por vuelta).
-- ───────────────────────────────────────────────────────────────
select cron.unschedule(jobid) from cron.job where jobname = 'mails-pedidos-reintento';

select cron.schedule(
  'mails-pedidos-reintento',
  '*/10 * * * *',
  $cron$
    select app.avisar_mails_pedidos()
    where exists (
      select 1 from public.pedido_tienda_mail
      where estado in ('pendiente', 'enviando', 'error')
        and intentos < 3
        and creado_en > now() - interval '1 day'
    );
  $cron$
);
