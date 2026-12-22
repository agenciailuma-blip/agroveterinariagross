-- ═══════════════════════════════════════════════════════════════
-- Modificar un pedido mayorista que todavía no se corroboró
--
-- Pedido del vendedor de calle, que Lucas pasó el 22/12: agregar o sacar
-- productos y cambiar cantidades sin cancelar el pedido y armar otro.
-- Spec: docs/specs/2026-12-22 Modificar un pedido mayorista.md
--
-- Sólo mientras está «Para corroborar» (pendiente). No toca pedidos que
-- ya están, ni ventas, stock, cuentas o facturación. Las PC con la
-- versión anterior siguen andando: lo nuevo que mandan las pantallas es
-- opcional.
-- ═══════════════════════════════════════════════════════════════

/*
  La revisión sube con cada modificación. Quien modifica o corrobora dice
  cuál tenía a la vista: si ya no es la misma, el pedido cambió y no se
  guarda a ciegas.
*/
alter table public.pedido_mayorista
  add column if not exists modificado_en  timestamptz,
  add column if not exists modificado_por uuid references public.usuario(id) on delete set null,
  add column if not exists revision       integer not null default 0;

comment on column public.pedido_mayorista.revision is
  'Cuántas veces se modificó después de llegar al local.';

/*
  Reemplaza los renglones todos juntos o ninguno.

  Lo que ya estaba conserva su precio, aunque cambie la cantidad o el
  producto haya salido de la lista: es lo que se le dijo al cliente. Lo
  que se agrega va al precio de hoy de la lista del cliente. Otro precio,
  sólo con su permiso y en un pedido propio: al facturar, el precio
  cambiado queda anotado a nombre del vendedor del pedido.

  Si un encargado ya había autorizado el pedido de un cliente con deuda
  vencida y el total sube, la autorización se pide de nuevo: era para
  otro importe.
*/
create or replace function public.mayorista_modificar_pedido(
  p_id            uuid,
  p_lineas        jsonb,
  p_observaciones text,
  p_revision      integer
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido       public.pedido_mayorista;
  v_antes        jsonb;
  v_linea        jsonb;
  v_producto     uuid;
  v_cantidad     numeric;
  v_precio       numeric;
  v_de_lista     numeric;
  v_orden        int := 0;
  v_vistos       uuid[] := '{}';
  v_puede_precio boolean;
  v_total_antes  numeric;
  v_total        numeric;
begin
  if not app.puede_ver_mayorista() then
    raise exception 'No tenés permiso para la venta mayorista.';
  end if;

  select * into v_pedido from public.pedido_mayorista where id = p_id for update;
  -- El de otro vendedor contesta igual que el que no existe.
  if v_pedido.id is null
     or not (app.tiene_permiso('mayorista.atender')
             or coalesce(v_pedido.vendedor_id = app.usuario_actual_id(), false)) then
    raise exception 'No podés modificar este pedido.';
  end if;
  if v_pedido.estado = 'confirmado' then
    raise exception 'El local ya corroboró este pedido: no se puede modificar.';
  end if;
  if v_pedido.estado <> 'pendiente' then
    raise exception 'El pedido está % y ya no se puede modificar.', v_pedido.estado;
  end if;
  if p_revision is distinct from v_pedido.revision then
    raise exception 'El pedido cambió desde que lo abriste. Volvé y miralo antes de modificarlo.';
  end if;
  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'El pedido quedaría sin productos: si no se manda nada, cancelalo.';
  end if;

  v_puede_precio := app.tiene_permiso('mayorista.cambiar_precio')
                    and coalesce(v_pedido.vendedor_id = app.usuario_actual_id(), false);

  select coalesce(jsonb_object_agg(l.producto_id::text,
                    jsonb_build_object('precio', l.precio, 'precio_lista', l.precio_lista)), '{}'::jsonb),
         coalesce(sum(round(l.cantidad * l.precio, 2)), 0)
  into v_antes, v_total_antes
  from public.pedido_mayorista_linea l where l.pedido_id = p_id;

  delete from public.pedido_mayorista_linea where pedido_id = p_id;

  for v_linea in select * from jsonb_array_elements(p_lineas)
  loop
    v_producto := (v_linea ->> 'producto_id')::uuid;
    v_cantidad := (v_linea ->> 'cantidad')::numeric;
    -- NaN es mayor que todo: sin mirarlo aparte, pasaría.
    if v_cantidad is null or v_cantidad <= 0 or v_cantidad = 'NaN'::numeric then
      raise exception 'Hay una cantidad que no es válida.';
    end if;
    if v_producto is null or v_producto = any (v_vistos) then
      raise exception 'Hay un producto que no es válido o está repetido.';
    end if;
    v_vistos := v_vistos || v_producto;

    if v_antes ? v_producto::text then
      v_de_lista := (v_antes -> v_producto::text ->> 'precio_lista')::numeric;
      v_precio   := (v_antes -> v_producto::text ->> 'precio')::numeric;
    else
      select ppl.precio into v_de_lista from public.producto_precio_lista ppl
      join public.producto p on p.id = ppl.producto_id and p.eliminado_en is null and p.activo
      where ppl.producto_id = v_producto
        and ppl.lista_precio_id = app.lista_mayorista_de(v_pedido.cliente_id);
      if v_de_lista is null then
        raise exception 'Un producto que agregaste no está en la lista de precios de este cliente. Sacalo y guardá de nuevo.';
      end if;
      v_precio := v_de_lista;
    end if;

    if v_puede_precio and (v_linea ->> 'precio') is not null then
      v_precio := (v_linea ->> 'precio')::numeric;
      if v_precio < 0 or v_precio = 'NaN'::numeric then
        raise exception 'Hay un precio que no es válido.';
      end if;
    end if;

    v_orden := v_orden + 1;
    insert into public.pedido_mayorista_linea (pedido_id, orden, producto_id, cantidad, precio_lista, precio)
    values (p_id, v_orden, v_producto, v_cantidad, v_de_lista, v_precio);
  end loop;

  select sum(round(l.cantidad * l.precio, 2)) into v_total
  from public.pedido_mayorista_linea l where l.pedido_id = p_id;
  if v_total > v_total_antes then
    update public.pedido_mayorista
    set vencido_autorizado_por = null, vencido_autorizado_en = null, vencido_autorizado_monto = null
    where id = p_id and vencido_autorizado_en is not null;
  end if;

  update public.pedido_mayorista
  set observaciones  = nullif(btrim(coalesce(p_observaciones, '')), ''),
      modificado_en  = now(),
      modificado_por = app.usuario_actual_id(),
      revision       = revision + 1
  where id = p_id;

  return json_build_object('id', p_id, 'numero', v_pedido.numero, 'revision', v_pedido.revision + 1);
end;
$$;

revoke all on function public.mayorista_modificar_pedido(uuid, jsonb, text, integer) from public, anon;
grant execute on function public.mayorista_modificar_pedido(uuid, jsonb, text, integer) to authenticated, service_role;

-- ── Corroborar: que no entre lo que no se vio ───────────────────
-- Se borra la de dos datos: con las dos, llamarla sin la revisión sería ambiguo.
drop function if exists public.mayorista_confirmar_pedido(uuid, jsonb);

create function public.mayorista_confirmar_pedido(p_id uuid, p_cantidades jsonb default null, p_revision integer default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_pedido public.pedido_mayorista;
  v_item   jsonb;
  v_cant   numeric;
begin
  if not app.tiene_permiso('mayorista.atender') then
    raise exception 'No tenés permiso para atender los pedidos mayoristas.';
  end if;

  select * into v_pedido from public.pedido_mayorista where id = p_id for update;
  if v_pedido.id is null then
    raise exception 'El pedido no existe.';
  end if;
  if v_pedido.estado not in ('pendiente', 'confirmado') then
    raise exception 'El pedido está % y ya no se puede corregir.', v_pedido.estado;
  end if;

  -- Las pantallas de antes no la mandan: ahí no se controla.
  if p_revision is not null and p_revision <> v_pedido.revision then
    raise exception 'El vendedor modificó este pedido mientras lo mirabas. Revisalo de nuevo antes de corroborarlo.';
  end if;

  if p_cantidades is not null then
    for v_item in select * from jsonb_array_elements(p_cantidades)
    loop
      v_cant := (v_item ->> 'cantidad')::numeric;
      if v_cant is null or v_cant < 0 or v_cant = 'NaN'::numeric then
        raise exception 'Hay una cantidad que no es válida.';
      end if;
      if v_cant = 0 then
        delete from public.pedido_mayorista_linea
        where pedido_id = p_id and producto_id = (v_item ->> 'producto_id')::uuid;
      else
        update public.pedido_mayorista_linea set cantidad = v_cant
        where pedido_id = p_id and producto_id = (v_item ->> 'producto_id')::uuid;
      end if;
    end loop;

    if not exists (select 1 from public.pedido_mayorista_linea where pedido_id = p_id) then
      raise exception 'El pedido quedaría sin productos: si no se manda nada, cancelalo.';
    end if;
  end if;

  update public.pedido_mayorista
  set estado = 'confirmado',
      confirmado_en = coalesce(confirmado_en, now()),
      confirmado_por = coalesce(confirmado_por, app.usuario_actual_id())
  where id = p_id;
end;
$$;

revoke all on function public.mayorista_confirmar_pedido(uuid, jsonb, integer) from public, anon;
grant execute on function public.mayorista_confirmar_pedido(uuid, jsonb, integer) to authenticated, service_role;

-- ── La lista: quién lo modificó y cuándo ────────────────────────
drop function if exists public.mayorista_pedidos(text, date, date, text, text);

create function public.mayorista_pedidos(
  p_vista   text,
  p_desde   date default null,
  p_hasta   date default null,
  p_cliente text default null,
  p_numero  text default null
)
returns table(id uuid, numero bigint, estado text, cliente_id uuid, cliente_nombre text, cliente_localidad text,
              cliente_ruta text, cliente_domicilio text, cliente_telefono text, cliente_email text,
              cliente_condicion_iva_id smallint, vendedor_nombre text, observaciones text,
              armado_en timestamp with time zone, recibido_en timestamp with time zone,
              confirmado_en timestamp with time zone, confirmado_por_nombre text,
              facturado_en timestamp with time zone, cancelado_en timestamp with time zone,
              motivo_cancelacion text, total numeric, lineas jsonb, venta_id uuid, venta_codigo text,
              documentacion text, comprobante_id uuid, comprobante_numero text, comprobante_cae text,
              interno_id uuid, interno_numero text, remito_id uuid, remito_numero text,
              mail_destinatario text, mail_estado text, mail_error text, mail_en timestamp with time zone,
              cliente_vencido numeric, cliente_vencido_desde date, vencido_autorizado_en timestamp with time zone,
              vencido_autorizado_por_nombre text, cliente_pide_proforma boolean,
              modificado_en timestamp with time zone, modificado_por_nombre text, revision integer, propio boolean)
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  v_todo boolean := app.tiene_permiso('mayorista.atender');
  v_yo   uuid := app.usuario_actual_id();
  v_ve_deuda boolean := v_todo or app.tiene_permiso('mayorista.ver_deuda');
  v_cliente text := nullif(btrim(coalesce(p_cliente, '')), '');
  v_num  record;
  v_filtra boolean;
begin
  if not app.puede_ver_mayorista() then
    raise exception 'No tenés permiso para la venta mayorista.';
  end if;
  select * into v_num from app.numero_buscado(p_numero);
  v_filtra := p_desde is not null or p_hasta is not null or v_cliente is not null or v_num.numero is not null;

  return query
  select pm.id, pm.numero, pm.estado, c.id, c.nombre, c.localidad, c.ruta,
         nullif(concat_ws(' ', c.calle, c.numero), ''), c.telefono, c.email, c.condicion_iva_id,
         vend.nombre, pm.observaciones, pm.armado_en, pm.recibido_en, pm.confirmado_en, conf.nombre,
         pm.facturado_en, pm.cancelado_en, pm.motivo_cancelacion,
         coalesce((select sum(round(l.cantidad * l.precio, 2)) from public.pedido_mayorista_linea l where l.pedido_id = pm.id), 0),
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'producto_id', l.producto_id, 'codigo', p.codigo, 'nombre', p.nombre_interno,
                    'cantidad', l.cantidad, 'precio', l.precio, 'precio_lista', l.precio_lista,
                    'stock', case when v_todo or app.tiene_permiso('mayorista.ver_stock') then coalesce(s.cantidad, 0) end)
                  order by l.orden)
           from public.pedido_mayorista_linea l
           join public.producto p on p.id = l.producto_id
           left join public.stock_saldo s on s.producto_id = l.producto_id
           where l.pedido_id = pm.id), '[]'::jsonb),
         v.id, v.codigo, v.documentacion,
         comp.id, comp.numero_texto, comp.cae,
         interno.id, interno.numero_texto,
         rem.id, rem.numero_texto,
         pm.mail_destinatario, pm.mail_estado, pm.mail_error, pm.mail_en,
         case when v_ve_deuda then coalesce(d.vencido_30 + d.vencido_60 + d.vencido_mas_60, 0) end,
         case when v_ve_deuda then d.vencimiento_mas_antiguo end,
         pm.vencido_autorizado_en, aut.nombre,
         c.pide_proforma,
         pm.modificado_en, modi.nombre, pm.revision,
         coalesce(pm.vendedor_id = v_yo, false)
  from public.pedido_mayorista pm
  join public.cliente c on c.id = pm.cliente_id
  left join public.usuario vend on vend.id = pm.vendedor_id
  left join public.usuario conf on conf.id = pm.confirmado_por
  left join public.usuario modi on modi.id = pm.modificado_por
  left join public.usuario aut on aut.id = pm.vencido_autorizado_por
  left join public.vista_deuda_antiguedad d on d.cliente_id = c.id
  left join public.venta v on v.id = pm.venta_id
  left join lateral (
    select co.id, co.numero, pv.numero as pv_numero,
           lpad(pv.numero::text, 4, '0') || '-' || lpad(co.numero::text, 8, '0') as numero_texto,
           co.cae
    from public.comprobante co
    left join public.punto_venta pv on pv.id = co.punto_venta_id
    where co.venta_id = pm.venta_id and co.estado <> 'anulado'
    order by co.creado_en desc limit 1
  ) comp on true
  left join lateral (
    select n.id, n.numero, n.serie, n.serie || '-' || lpad(n.numero::text, 8, '0') as numero_texto
    from public.comprobante_no_fiscal n
    where n.venta_id = pm.venta_id and n.tipo_clave = 'comprobante_interno' and n.anulado_en is null
    order by n.creado_en desc limit 1
  ) interno on true
  left join lateral (
    select n.id, n.numero, n.serie, n.serie || '-' || lpad(n.numero::text, 8, '0') as numero_texto
    from public.comprobante_no_fiscal n
    where n.venta_id = pm.venta_id and n.tipo_clave = 'remito' and n.anulado_en is null
    order by n.creado_en desc limit 1
  ) rem on true
  where (v_todo or pm.vendedor_id = v_yo)
    and case p_vista
          when 'pendientes' then pm.estado in ('pendiente', 'confirmado')
          when 'facturados' then pm.estado = 'facturado' and (v_filtra or pm.facturado_en > now() - interval '60 days')
          when 'cancelados' then pm.estado = 'cancelado' and (v_filtra or pm.cancelado_en > now() - interval '60 days')
          else true
        end
    and (p_desde is null or pm.recibido_en >= (p_desde::timestamp at time zone 'America/Argentina/Buenos_Aires'))
    and (p_hasta is null or pm.recibido_en < ((p_hasta + 1)::timestamp at time zone 'America/Argentina/Buenos_Aires'))
    and (v_cliente is null
     or c.nombre ilike '%' || v_cliente || '%'
     or coalesce(c.nombre_fantasia, '') ilike '%' || v_cliente || '%')
    -- El número del pedido, o el de su factura, proforma o remito.
    and (v_num.numero is null
     or (v_num.serie is null and pm.numero = v_num.numero)
     or (comp.numero = v_num.numero and (v_num.serie is null or comp.pv_numero = v_num.serie))
     or (interno.numero = v_num.numero and (v_num.serie is null
          or nullif(regexp_replace(interno.serie, '\D', '', 'g'), '')::integer = v_num.serie))
     or (rem.numero = v_num.numero and (v_num.serie is null
          or nullif(regexp_replace(rem.serie, '\D', '', 'g'), '')::integer = v_num.serie)))
  order by pm.recibido_en desc;
end;
$function$;

revoke all on function public.mayorista_pedidos(text, date, date, text, text) from public, anon;
grant execute on function public.mayorista_pedidos(text, date, date, text, text) to authenticated, service_role;

notify pgrst, 'reload schema';
