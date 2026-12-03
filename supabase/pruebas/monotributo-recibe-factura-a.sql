-- Al monotributista se le emite Factura A (03/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo. Se corre en el
-- mismo envío que la migración 20261203120000, pegada a continuación.

do $$
declare
  v_monotributista uuid;
  v_consumidor uuid;
  v_quedan int;
  v_duplicados int;
  v_hechos text := '';
begin
  -- 1. La tabla
  if exists (select 1 from public.condicion_iva_receptor where id in (6, 13, 16) and tipo_comprobante <> 'A') then
    raise exception 'FALLA: alguna condición de monotributo sigue con B';
  end if;
  if exists (select 1 from public.condicion_iva_receptor where id in (4, 5, 7, 15) and tipo_comprobante <> 'B') then
    raise exception 'FALLA: se tocó una condición que sigue con B';
  end if;
  if (select tipo_comprobante from public.condicion_iva_receptor where id = 1) <> 'A' then
    raise exception 'FALLA: el Responsable Inscripto dejó de ser A';
  end if;
  v_hechos := v_hechos || ' tabla';

  -- La letra que da la base para un cliente monotributista y uno consumidor final.
  select id into v_monotributista from public.cliente where condicion_iva_id = 6 and eliminado_en is null limit 1;
  select id into v_consumidor from public.cliente where condicion_iva_id = 5 and eliminado_en is null limit 1;
  if v_monotributista is null or v_consumidor is null then
    raise exception 'FALLA: faltan un cliente monotributista y uno consumidor final para probar';
  end if;
  if public.tipo_comprobante_para(v_monotributista) <> 'A' then
    raise exception 'FALLA: al monotributista la base le sigue dando B';
  end if;
  if public.tipo_comprobante_para(v_consumidor) <> 'B' then
    raise exception 'FALLA: al consumidor final ya no le da B';
  end if;
  v_hechos := v_hechos || ' letra';

  -- 2. Un monotributo sin CUIT no se puede guardar.
  begin
    update public.cliente set tipo_documento_id = 96, numero_documento = '12345678' where id = v_monotributista;
    raise exception 'FALLA: se pudo dejar un monotributista con DNI';
  exception when check_violation then
    null;
  end;
  v_hechos := v_hechos || ' cuit';

  -- 2b. La tienda deja entrar a un monotributista sin CUIT, y el importador habla de los dos.
  if position('Dijo ser monotributista pero no mandó CUIT' in
       pg_get_functiondef('app.registrar_pedido_de_la_tienda(uuid, jsonb)'::regprocedure)) = 0 then
    raise exception 'FALLA: la tienda no contempla al monotributista sin CUIT';
  end if;
  if position('inscripto o monotributo' in pg_get_functiondef('public.importar_clientes(jsonb, date)'::regprocedure)) = 0 then
    raise exception 'FALLA: el importador sigue hablando sólo del inscripto';
  end if;
  v_hechos := v_hechos || ' tienda';

  -- 3. No queda ninguna factura sin CAE con la letra vieja, y la numeración no se pisó.
  select count(*) into v_quedan
  from public.comprobante c
  join public.tipo_comprobante t on t.id = c.tipo_comprobante_id
  join public.condicion_iva_receptor ci on ci.id = c.receptor_condicion_iva_id
  where c.estado in ('pendiente', 'rechazado') and c.cae is null and c.modalidad = 'cae'
    and t.familia = 'factura' and t.clase <> ci.tipo_comprobante;
  if v_quedan > 0 then
    raise exception 'FALLA: quedan % facturas sin CAE con la letra vieja', v_quedan;
  end if;

  select count(*) into v_duplicados from (
    select punto_venta_id, tipo_comprobante_id, numero from public.comprobante
    where estado <> 'anulado' group by 1, 2, 3 having count(*) > 1) d;
  if v_duplicados > 0 then
    raise exception 'FALLA: hay números repetidos';
  end if;
  v_hechos := v_hechos || ' rechazadas';

  raise exception 'PRUEBA OK:%', v_hechos;
end;
$$;
