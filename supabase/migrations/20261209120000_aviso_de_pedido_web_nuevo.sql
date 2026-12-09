/*
  ─────────────────────────────────────────────────────────────
  Aviso de pedido web nuevo (pedido de Lucas, 09/12)

  José atiende las ventas online y se le pasaban los pedidos: el único
  aviso era el numerito del menú, que además sumaba las devoluciones
  pendientes de pedidos cancelados (marcaba 7 con 2 pedidos).

  Tres cosas:
    1. Quién recibe el mail: aviso_pedido_web, una fila por persona con
       la dirección a la que le llega. José vende con PIN y no tiene
       correo para entrar, así que la dirección del aviso va aparte de
       la de la sesión. Lo carga quien administra usuarios.
    2. El mail: al entrar un pedido, se anota un aviso «nuevo» por cada
       persona en pedido_tienda_mail y sale por mails-pedidos, con el
       mismo reintento que los mails al comprador. Para eso la tabla
       deja de admitir un solo mail por tipo y por pedido: pasa a uno
       por tipo, pedido y dirección.
    3. El numerito: cuenta sólo los pedidos por preparar o entregar.

  El cartel y la campanita son de la app (en las PC que lo tengan
  prendido) y no necesitan nada de la base.
  ─────────────────────────────────────────────────────────────
*/

-- Si ya se corrió, no se repite.
do $$
begin
  if to_regclass('public.aviso_pedido_web') is not null then
    raise exception 'La migración del aviso de pedido web nuevo ya está aplicada.';
  end if;
end;
$$;

-- ───────────────────────────────────────────────────────────────
-- 1. Quién recibe el mail
-- ───────────────────────────────────────────────────────────────
create table public.aviso_pedido_web (
  usuario_id     uuid primary key references public.usuario (id) on delete cascade,
  mail           text not null check (mail ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' and length(mail) <= 200),
  creado_en      timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

comment on table public.aviso_pedido_web is
  'Las personas a las que les llega un mail cuando entra un pedido de la tienda, con la dirección del aviso (no es la de la sesión).';

alter table public.aviso_pedido_web enable row level security;

create policy aviso_pedido_web_gestionar on public.aviso_pedido_web
  for all to authenticated
  using ((select app.tiene_permiso('usuarios.gestionar')))
  with check ((select app.tiene_permiso('usuarios.gestionar')));

revoke all on public.aviso_pedido_web from anon, authenticated;
grant select, insert, update, delete on public.aviso_pedido_web to authenticated;

-- Decide quién recibe los datos de los compradores: queda en el registro
-- de auditoría, como las fichas de las personas (20261119120000).
create trigger aviso_pedido_web_auditoria
  after insert or update or delete on public.aviso_pedido_web
  for each row execute function app.auditar_cambio('usuario_id');

-- ───────────────────────────────────────────────────────────────
-- 2. El aviso «nuevo» en la cola de mails de los pedidos
-- ───────────────────────────────────────────────────────────────
alter table public.pedido_tienda_mail drop constraint pedido_tienda_mail_tipo_check;
alter table public.pedido_tienda_mail add constraint pedido_tienda_mail_tipo_check
  check (tipo in ('recibido', 'listo', 'salio', 'retirado', 'cancelado', 'nuevo'));

-- Al comprador le sigue llegando uno por tipo (tiene una sola dirección);
-- el «nuevo» sale una vez por cada dirección del local.
alter table public.pedido_tienda_mail drop constraint pedido_tienda_mail_pedido_id_tipo_key;
create unique index pedido_tienda_mail_uno_por_direccion
  on public.pedido_tienda_mail (pedido_id, tipo, lower(destinatario));

-- El mismo disparador de los mails al comprador (20261130160000), con el
-- único cambio que pide el índice nuevo en el «on conflict».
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
      when new.estado = 'entregado' and new.entrega = 'retira' then 'retirado'
      when new.estado = 'cancelado' then 'cancelado'
    end;
  end if;

  if v_tipo is null or v_mail is null or app.mail_de_prueba(v_mail)
     or not app.envio_de_mails_activo() then
    return null;
  end if;

  if v_tipo = 'recibido' and (
       select count(*) from public.pedido_tienda_mail m
       where lower(m.destinatario) = lower(v_mail)
         and m.tipo = 'recibido'
         and m.creado_en > now() - interval '1 day') >= 3 then
    return null;
  end if;

  begin
    insert into public.pedido_tienda_mail (pedido_id, tipo, destinatario)
    values (new.id, v_tipo, v_mail)
    on conflict (pedido_id, tipo, (lower(destinatario))) do nothing;

    if found then
      perform app.avisar_mails_pedidos();
    end if;
  exception when others then
    raise warning 'pedido_tienda_anota_su_mail (%): %', new.id, sqlerrm;
  end;

  return null;
end;
$$;

-- Al entrar un pedido, un «nuevo» por cada persona del local que lo pidió.
-- Los pedidos de prueba de la tienda (dirección de prueba) no avisan.
create or replace function app.pedido_tienda_avisa_al_local()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_comprador text := nullif(btrim(new.email), '');
  v_anotados  integer;
begin
  if (v_comprador is not null and app.mail_de_prueba(v_comprador))
     or not app.envio_de_mails_activo() then
    return null;
  end if;

  -- Tope de 30 avisos al local por hora: una tanda de pedidos falsos no
  -- llena las casillas ni gasta el cupo de mails de las facturas. Lo que
  -- quede afuera igual se ve en la campanita y el cartel.
  if (select count(*) from public.pedido_tienda_mail m
      where m.tipo = 'nuevo' and m.creado_en > now() - interval '1 hour') >= 30 then
    return null;
  end if;

  -- Un mail nunca frena el pedido.
  begin
    insert into public.pedido_tienda_mail (pedido_id, tipo, destinatario)
    select new.id, 'nuevo', btrim(a.mail)
    from public.aviso_pedido_web a
    join public.usuario u on u.id = a.usuario_id
    where u.activo and u.eliminado_en is null
    on conflict (pedido_id, tipo, (lower(destinatario))) do nothing;

    get diagnostics v_anotados = row_count;
    if v_anotados > 0 then
      perform app.avisar_mails_pedidos();
    end if;
  exception when others then
    raise warning 'pedido_tienda_avisa_al_local (%): %', new.id, sqlerrm;
  end;

  return null;
end;
$$;

revoke all on function app.pedido_tienda_avisa_al_local() from public, anon, authenticated;

create trigger pedido_tienda_avisa_al_local
  after insert on public.pedido_tienda
  for each row
  execute function app.pedido_tienda_avisa_al_local();

-- ───────────────────────────────────────────────────────────────
-- 3. El numerito: sólo pedidos por preparar o entregar. Las devoluciones
--    pendientes siguen a la vista en Pedidos web.
-- ───────────────────────────────────────────────────────────────
create or replace function public.pedidos_web_pendientes()
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.tiene_permiso('tienda.pedidos') then (
    select count(*) from public.pedido_tienda where estado in ('recibido', 'preparado')
  )::integer else 0 end
$$;
