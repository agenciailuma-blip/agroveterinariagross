-- ═══════════════════════════════════════════════════════════════
-- AL MONOTRIBUTISTA SE LE EMITE FACTURA A (03/12)
--
-- Síntoma: ARCA rechazó la factura de un pedido mayorista con
-- «10243: El campo Condicion IVA receptor no es valido para la clase
-- de comprobante informado».
--
-- La tabla de condiciones decía que al monotributista se le emite B.
-- Gross es Responsable Inscripto y ARCA sólo acepta Factura A para
-- las tres condiciones de monotributo (Responsable Monotributo,
-- Monotributista Social y Monotributo Trabajador Independiente
-- Promovido): es lo que devuelve FEParamGetCondicionIvaReceptor. Las
-- demás (exento, consumidor final, no categorizado, no alcanzado, del
-- exterior) siguen con B.
--
-- La letra se decide en un solo lugar —esta tabla— tanto en la base
-- (tipo_comprobante_para) como en las cajas sin conexión, que la bajan
-- entera. Corregir la tabla alcanza para lo que se facture de ahora en
-- más.
--
-- Tres cosas:
--   1. La tabla: monotributo → A.
--   2. La Factura A pide CUIT: la regla que ya tenía el Responsable
--      Inscripto vale también para el monotributo. Hoy los 63
--      monotributistas activos tienen CUIT.
--      Dos lugares que cargan clientes se ajustan a la regla: el
--      pedido de la tienda (un monotributista sin CUIT entra como
--      consumidor final y marcado para revisar, igual que el inscripto)
--      y el mensaje del importador de clientes.
--   3. Las facturas que quedaron sin CAE con la letra vieja
--      (pendientes o rechazadas, ninguna llegó a ARCA) pasan a la letra
--      que corresponde, con un número libre de esa letra. Al
--      reintentarlas desde Facturación, la alineación con ARCA les da
--      el número definitivo.
--
-- Frenos: corta si la base no tiene la tabla de condiciones de ARCA.
-- Correrla dos veces no cambia nada: la segunda, los pasos 1 y 3 no
-- encuentran qué corregir y el 2 vuelve a crear la misma regla.
-- ═══════════════════════════════════════════════════════════════

do $$
begin
  if not exists (select 1 from public.condicion_iva_receptor where id = 6) then
    raise exception 'Esta base no tiene la condición 6 (Responsable Monotributo): no es la del sistema.';
  end if;
end;
$$;

-- 1. La tabla
update public.condicion_iva_receptor
   set tipo_comprobante = 'A'
 where id in (6, 13, 16)
   and tipo_comprobante <> 'A';

-- 2. La Factura A pide CUIT
alter table public.cliente drop constraint if exists cliente_ri_requiere_cuit;
alter table public.cliente add constraint cliente_ri_requiere_cuit check (
  condicion_iva_id not in (1, 6, 13, 16)
  or (tipo_documento_id = 80 and numero_documento is not null)
);

comment on constraint cliente_ri_requiere_cuit on public.cliente is
  'A quien se le emite Factura A (Responsable Inscripto o monotributo) necesita CUIT: con DNI o sin identificar, ARCA la rechaza.';

-- 2b. El pedido de la tienda y el importador.
--
-- Se corrigen sobre el texto que está vivo en la base (la versión de
-- la tienda en producción está compactada y no es letra por letra la
-- del repositorio): se busca el renglón exacto y, si no aparece, corta
-- en vez de adivinar. Si ya está corregido, no hace nada.
do $$
declare
  v_def text;
  v_ancla text := $a$  if v_cond_iva = 1 and (v_tipo_doc <> 80 or v_doc = '') then$a$;
  v_nuevo text := $n$  if v_cond_iva = 6 and (v_tipo_doc <> 80 or v_doc = '') then
    v_cond_iva := 5; v_revisar := array_append(v_revisar, 'Dijo ser monotributista pero no mandó CUIT');
  end if;
$n$;
begin
  v_def := pg_get_functiondef('app.registrar_pedido_de_la_tienda(uuid, jsonb)'::regprocedure);
  if position('Dijo ser monotributista' in v_def) = 0 then
    if position(v_ancla in v_def) = 0 then
      raise exception 'No encontré en registrar_pedido_de_la_tienda el caso del inscripto sin CUIT: revisar a mano.';
    end if;
    execute replace(v_def, v_ancla, v_nuevo || v_ancla);
  end if;

  v_def := pg_get_functiondef('public.importar_clientes(jsonb, date)'::regprocedure);
  if position('Es Responsable Inscripto: necesita un CUIT' in v_def) > 0 then
    execute replace(v_def, 'Es Responsable Inscripto: necesita un CUIT',
                           'Se le hace Factura A (inscripto o monotributo): necesita un CUIT');
  end if;
end;
$$;

-- 3. Las facturas sin CAE con la letra vieja
do $$
declare
  r record;
  v_tipo smallint;
begin
  for r in
    select c.id, c.punto_venta_id, ci.tipo_comprobante as clase_correcta
    from public.comprobante c
    join public.tipo_comprobante t on t.id = c.tipo_comprobante_id
    join public.condicion_iva_receptor ci on ci.id = c.receptor_condicion_iva_id
    where c.estado in ('pendiente', 'rechazado')
      and c.cae is null
      and c.modalidad = 'cae'
      and t.familia = 'factura'
      and t.clase <> ci.tipo_comprobante
    order by c.creado_en
  loop
    select id into v_tipo from public.tipo_comprobante
     where clase = r.clase_correcta and familia = 'factura' and activo;
    if v_tipo is null then
      raise exception 'No hay tipo de factura activo para la clase %.', r.clase_correcta;
    end if;

    update public.comprobante
       set tipo_comprobante_id = v_tipo,
           numero              = app.siguiente_numero_comprobante(r.punto_venta_id, v_tipo),
           arca_resultado      = null,
           arca_observaciones  = null,
           arca_errores        = null
     where id = r.id;
  end loop;
end;
$$;
