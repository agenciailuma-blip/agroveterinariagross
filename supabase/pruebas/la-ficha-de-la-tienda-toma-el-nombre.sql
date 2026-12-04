-- La ficha que creó la tienda toma el nombre del último pedido (04/12).
--
-- No deja nada escrito: termina siempre con un error que dice el
-- resultado («PRUEBA OK» o qué falló) y deshace todo, pedidos, ventas,
-- fichas y mails encolados incluidos. Se corre después de la migración
-- 20261204190000.
--
-- Ojo: toda la prueba es una sola transacción y now() no cambia. Por
-- eso cada ficha que no debe tocarse recibe DOS pedidos: en el segundo
-- ya tiene una venta WEB «nacida con ella», y la única protección que
-- queda es la que se está probando.

do $$
declare
  v_canal uuid := (select id from public.canal where nombre = 'Tienda online');
  v_producto uuid;
  v_precio numeric;
  v_usuario uuid := (select id from public.usuario limit 1);
  v_mail text := 'prueba.nombre@ejemplo.test';
  v_ficha uuid;
  v_otra uuid;
  v_hechos text := '';
  v_n int := 0;
  v_caso record;
begin
  if v_canal is null then raise exception 'FALLA: no encontré el canal Tienda online'; end if;
  if v_usuario is null then raise exception 'FALLA: no hay ningún usuario para simular la oficina'; end if;
  select pc.producto_id, pc.precio into v_producto, v_precio
  from app.productos_de_canal(v_canal) pc where pc.precio > 0 limit 1;
  if v_producto is null then raise exception 'FALLA: no hay un producto con precio en la tienda'; end if;
  if exists (select 1 from public.cliente where numero_documento in ('99000001', '99000002', '99000003', '99000004')) then
    raise exception 'FALLA: los DNI de prueba ya existen: elegir otros';
  end if;

  -- 1. Primera compra con un DNI nuevo: crea la ficha con ese nombre.
  v_n := v_n + 1;
  perform app.registrar_pedido_de_la_tienda(v_canal, jsonb_build_object(
    'numero', 'PRUEBA-NOMBRE-' || v_n, 'entrega', jsonb_build_object('tipo', 'retira'),
    'comprador', jsonb_build_object('nombre', 'Administrador Prueba', 'documento', '99000001', 'email', v_mail),
    'productos', jsonb_build_array(jsonb_build_object('id', v_producto, 'cantidad', 1, 'precio', v_precio))));
  select id into v_ficha from public.cliente where numero_documento = '99000001';
  if v_ficha is null then raise exception 'FALLA: la primera compra no creó la ficha'; end if;
  if (select nombre from public.cliente where id = v_ficha) is distinct from 'Administrador Prueba' then
    raise exception 'FALLA: la primera compra no creó la ficha con su nombre';
  end if;
  v_hechos := v_hechos || ' crea';

  -- 2. Segunda compra con otro nombre y el mismo mail (con otras mayúsculas): lo toma.
  v_n := v_n + 1;
  perform app.registrar_pedido_de_la_tienda(v_canal, jsonb_build_object(
    'numero', 'PRUEBA-NOMBRE-' || v_n, 'entrega', jsonb_build_object('tipo', 'retira'),
    'comprador', jsonb_build_object('nombre', 'Lucas Prueba', 'documento', '99000001', 'email', upper(v_mail)),
    'productos', jsonb_build_array(jsonb_build_object('id', v_producto, 'cantidad', 1, 'precio', v_precio))));
  if (select nombre from public.cliente where id = v_ficha) is distinct from 'Lucas Prueba' then
    raise exception 'FALLA: la ficha de la tienda no tomó el nombre nuevo';
  end if;
  if (select count(*) from public.cliente where numero_documento = '99000001') <> 1 then
    raise exception 'FALLA: se duplicó la ficha';
  end if;
  v_hechos := v_hechos || ' actualiza';

  -- 3. Alguien que sabe el DNI pero compra con otro mail: no le cambia el nombre.
  v_n := v_n + 1;
  perform app.registrar_pedido_de_la_tienda(v_canal, jsonb_build_object(
    'numero', 'PRUEBA-NOMBRE-' || v_n, 'entrega', jsonb_build_object('tipo', 'retira'),
    'comprador', jsonb_build_object('nombre', 'Otro Nombre', 'documento', '99000001', 'email', 'otro@ejemplo.test'),
    'productos', jsonb_build_array(jsonb_build_object('id', v_producto, 'cantidad', 1, 'precio', v_precio))));
  if (select nombre from public.cliente where id = v_ficha) is distinct from 'Lucas Prueba' then
    raise exception 'FALLA: un pedido con otro mail cambió el nombre';
  end if;
  v_hechos := v_hechos || ' otro-mail';

  -- 4. La oficina le corrige el nombre a mano: la tienda ya no lo pisa.
  update public.cliente set nombre = 'GROSS LUCAS' where id = v_ficha;
  -- Desde el SQL Editor no hay usuario: se anota como lo haría la pantalla.
  update public.auditoria set usuario_id = v_usuario
  where tabla = 'cliente' and registro_id = v_ficha and accion = 'update'
    and datos_despues ->> 'nombre' = 'GROSS LUCAS';
  if not found then raise exception 'FALLA: la auditoría no registró la corrección a mano'; end if;
  v_n := v_n + 1;
  perform app.registrar_pedido_de_la_tienda(v_canal, jsonb_build_object(
    'numero', 'PRUEBA-NOMBRE-' || v_n, 'entrega', jsonb_build_object('tipo', 'retira'),
    'comprador', jsonb_build_object('nombre', 'lucas', 'documento', '99000001', 'email', v_mail),
    'productos', jsonb_build_array(jsonb_build_object('id', v_producto, 'cantidad', 1, 'precio', v_precio))));
  if (select nombre from public.cliente where id = v_ficha) is distinct from 'GROSS LUCAS' then
    raise exception 'FALLA: la tienda pisó un nombre corregido a mano';
  end if;
  v_hechos := v_hechos || ' respeta-la-oficina';

  -- 5 a 7. Fichas que no creó la tienda, todas con el mismo mail del pedido para
  -- que lo único que las proteja sea la condición de cada caso. Dos pedidos cada una.
  for v_caso in
    select * from (values
      ('99000002', 'PÉREZ JUAN CARLOS', 'PRUEBA-99', false, interval '0'  , 'respeta-el-codigo'),
      ('99000003', 'GÓMEZ ANA',         null,        false, interval '1 day', 'respeta-la-ficha-vieja'),
      ('99000004', 'AGRO DEL SUR',      null,        true,  interval '0'  , 'respeta-al-mayorista')
    ) as t(doc, nombre, codigo, mayorista, antes, etiqueta)
  loop
    insert into public.cliente (codigo, nombre, tipo_persona, condicion_iva_id, tipo_documento_id,
                                numero_documento, email, mayorista, creado_en)
    values (v_caso.codigo, v_caso.nombre, 'fisica', 5, 96, v_caso.doc, v_mail, v_caso.mayorista, now() - v_caso.antes)
    returning id into v_otra;
    for i in 1..2 loop
      v_n := v_n + 1;
      perform app.registrar_pedido_de_la_tienda(v_canal, jsonb_build_object(
        'numero', 'PRUEBA-NOMBRE-' || v_n, 'entrega', jsonb_build_object('tipo', 'retira'),
        'comprador', jsonb_build_object('nombre', 'nombre de la tienda', 'documento', v_caso.doc, 'email', v_mail),
        'productos', jsonb_build_array(jsonb_build_object('id', v_producto, 'cantidad', 1, 'precio', v_precio))));
    end loop;
    if (select nombre from public.cliente where id = v_otra) is distinct from v_caso.nombre then
      raise exception 'FALLA (%): la tienda pisó el nombre', v_caso.etiqueta;
    end if;
    if (select count(*) from public.venta where cliente_id = v_otra and codigo like 'WEB-%') <> 2 then
      raise exception 'FALLA (%): los pedidos no quedaron en esa ficha', v_caso.etiqueta;
    end if;
    v_hechos := v_hechos || ' ' || v_caso.etiqueta;
  end loop;

  raise exception 'PRUEBA OK:%', v_hechos;
end;
$$;
