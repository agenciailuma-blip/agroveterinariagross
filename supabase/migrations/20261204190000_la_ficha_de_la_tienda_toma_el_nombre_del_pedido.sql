-- ═══════════════════════════════════════════════════════════════
-- LA FICHA QUE CREÓ LA TIENDA TOMA EL NOMBRE DEL ÚLTIMO PEDIDO (04/12)
--
-- Síntoma: Lucas compró en la tienda con su cuenta «Lucas Gross» y la
-- factura salió a nombre de «Administrador Gross».
--
-- Por qué: el pedido busca al cliente por documento. La primera compra
-- con ese DNI (27/11) creó la ficha con el nombre que tenía entonces la
-- cuenta de la tienda, y cada pedido siguiente reusa la ficha tal cual.
-- La caja factura con el nombre de la ficha.
--
-- Qué cambia: si la ficha la creó la tienda, el pedido le pone el
-- nombre que manda. Se reconoce porque no tiene código de cliente, no
-- es mayorista y nació en el mismo instante que un pedido WEB. Y sólo
-- si el pedido trae el mismo mail que la ficha: quien sabe el DNI de
-- otro no puede cambiarle el nombre comprando con ese DNI.
-- No se toca:
--   · la ficha de un cliente que el local ya tenía (tiene código, vino
--     del sistema viejo o la cargó la oficina): su nombre manda;
--   · la ficha a la que alguien con usuario ya le cambió el nombre a
--     mano (queda en la auditoría): esa corrección manda.
-- Las facturas ya emitidas guardan su nombre y no cambian.
--
-- Cómo: igual que el 03/12, se corrige la función que está en la base
-- en vez de reescribirla entera, buscando el renglón donde encuentra al
-- cliente por documento. Si no lo encuentra, frena; si ya está, no hace
-- nada.
--
-- Cómo volver atrás: docs/specs/2026-12-04 La ficha de la tienda toma
-- el nombre del pedido.md.
-- ═══════════════════════════════════════════════════════════════

do $$
declare
  v_def text;
  v_ancla text := $a$  if v_doc <> '' then select id into v_cliente_id from public.cliente where numero_documento = v_doc and eliminado_en is null order by creado_en limit 1; end if;
$a$;
  v_nuevo text := $n$  -- La ficha que creó la tienda toma el nombre del último pedido; la del local o la corregida a mano, no.
  if v_cliente_id is not null then
    update public.cliente cl set nombre = v_nombre
    where cl.id = v_cliente_id and cl.nombre is distinct from v_nombre and cl.codigo is null and not cl.mayorista
      and cl.email is not null and lower(btrim(cl.email)) = lower(nullif(btrim(v_comprador ->> 'email'), ''))
      and exists (select 1 from public.venta v where v.cliente_id = cl.id and v.codigo like 'WEB-%' and v.ocurrido_en = cl.creado_en)
      and not exists (select 1 from public.auditoria a where a.tabla = 'cliente' and a.registro_id = cl.id and a.accion = 'update'
                        and a.usuario_id is not null and a.datos_despues ? 'nombre');
  end if;
$n$;
begin
  v_def := pg_get_functiondef('app.registrar_pedido_de_la_tienda(uuid, jsonb)'::regprocedure);
  if position('La ficha que creó la tienda toma el nombre' in v_def) = 0 then
    if position(v_ancla in v_def) = 0 then
      raise exception 'No encontré en registrar_pedido_de_la_tienda dónde busca al cliente por documento: revisar a mano.';
    end if;
    execute replace(v_def, v_ancla, v_ancla || v_nuevo);
  end if;
end;
$$;
