/*
  ─────────────────────────────────────────────────────────────
  «Retiraste tu pedido»: la constancia de que pagó y retiró

  Pedido de Francisco el 30/11: un pedido de la tienda para retirar que se
  cobra en el local sin factura (proforma) no le dejaba al comprador
  ningún mail al entregarse; el último era «está listo». Ahora, al
  marcarlo entregado, sale «retiraste tu pedido» con el detalle y, si la
  venta está cobrada o se pagó en la web, «Pagado». Sale también cuando hay
  factura: la factura es otro mail, el del comprobante.

  Mismo circuito que los otros avisos (20261130120000): uno por pedido,
  sólo con mail del comprador y con el envío prendido.
  ─────────────────────────────────────────────────────────────
*/

alter table public.pedido_tienda_mail drop constraint pedido_tienda_mail_tipo_check;
alter table public.pedido_tienda_mail add constraint pedido_tienda_mail_tipo_check
  check (tipo in ('recibido', 'listo', 'salio', 'retirado', 'cancelado'));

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
