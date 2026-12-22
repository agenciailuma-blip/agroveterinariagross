-- Quién ve los costos (22/12), después de la migración 20261222220000.
--
-- Entra como cada rol, carga, corrige y cobra una venta, y termina SIEMPRE con un
-- error que dice el resultado («PRUEBA OK» o qué falló): ese error deshace todo.
-- Escribe en la base real mientras corre: va con el OK del usuario.
-- Que los dos reportes dieran lo mismo antes y después se comparó aparte, al
-- aplicar la migración (spec «2026-12-22 Quién puede ver los costos»).

do $$
declare
  v_admin uuid; v_encargado uuid; v_vendedor uuid; v_rol_vendedor uuid; v_rol_cajero uuid;
  v_usuario uuid; v_producto uuid; v_otro uuid; v_costo numeric; v_costo_otro numeric;
  v_cliente uuid; v_venta uuid := gen_random_uuid(); v_linea uuid := gen_random_uuid();
  v_aum uuid;
  r text; n bigint; m bigint; a numeric; t timestamptz;
  ms text := '';
begin
  select u.auth_user_id into v_admin from public.usuario u join public.rol ro on ro.id = u.rol_id
    where ro.nombre = 'Administrador' and u.activo and u.eliminado_en is null and u.auth_user_id is not null limit 1;
  select u.auth_user_id into v_encargado from public.usuario u join public.rol ro on ro.id = u.rol_id
    where ro.nombre = 'Encargado' and u.activo and u.eliminado_en is null and u.auth_user_id is not null limit 1;
  select u.auth_user_id, u.id, u.rol_id into v_vendedor, v_usuario, v_rol_vendedor
    from public.usuario u join public.rol ro on ro.id = u.rol_id
    where ro.nombre = 'Vendedor' and u.activo and u.eliminado_en is null and u.auth_user_id is not null limit 1;
  select id into v_rol_cajero from public.rol where nombre = 'Cajero' and eliminado_en is null;
  if v_admin is null or v_encargado is null or v_vendedor is null or v_rol_cajero is null then
    raise exception 'FALLA: falta un usuario para probar';
  end if;

  select id, costo into v_producto, v_costo from public.producto
    where costo > 0 and activo and eliminado_en is null and precio_venta > 0 and envase_id is null order by id limit 1;
  select id, costo into v_otro, v_costo_otro from public.producto
    where costo > 0 and activo and eliminado_en is null and precio_venta > 0 and envase_id is null
      and id <> v_producto and costo <> v_costo order by id limit 1;
  select id into v_cliente from public.cliente where codigo = 'CF';

  -- Un renglón de aumento, para que la tabla no esté vacía.
  insert into public.aumento_precio (porcentaje, alcance, motivo, aplicado_por)
    values (1, 'precio', 'PRUEBA', v_usuario) returning id into v_aum;
  insert into public.aumento_precio_linea (aumento_id, producto_id, precio_anterior, precio_nuevo, costo_anterior, costo_nuevo)
    values (v_aum, v_producto, 1, 1, 5, 5);

  foreach r in array array['Vendedor', 'Cajero', 'Encargado', 'Administrador'] loop
    if r = 'Cajero' then update public.usuario set rol_id = v_rol_cajero where id = v_usuario; end if;
    if r = 'Encargado' then update public.usuario set rol_id = v_rol_vendedor where id = v_usuario; end if;
    perform set_config('request.jwt.claims', json_build_object('role', 'authenticated', 'sub',
      case r when 'Encargado' then v_encargado when 'Administrador' then v_admin else v_vendedor end)::text, true);
    set local role authenticated;

    t := clock_timestamp();
    select count(*), count(coalesce(costo, margen_sobre_costo, margen_real, desvio_margen, precio_sugerido)) into n, m from public.vista_stock;
    ms := ms || format(E'\n%s: stock %s filas, %s con costo (%s ms)', r, n, m, round(extract(epoch from clock_timestamp() - t) * 1000));
    if n = 0 then raise exception 'FALLA: % no ve el stock', r; end if;
    if (m > 0) <> (r in ('Encargado', 'Administrador')) then raise exception 'FALLA: % ve % costos en stock', r, m; end if;

    select count(costo) into m from public.vista_stock_por_deposito;
    if (m > 0) <> (r in ('Encargado', 'Administrador')) then raise exception 'FALLA: % ve % costos por depósito', r, m; end if;
    select count(*), count(costo) into n, m from public.vista_inventario_linea;
    if n = 0 then raise exception 'FALLA: % no ve el inventario', r; end if;
    if (m > 0) <> (r in ('Encargado', 'Administrador')) then raise exception 'FALLA: % ve % costos en inventario', r, m; end if;
    select coalesce(sum(abs(diferencia_valorizada)), 0) into a from public.vista_inventario;
    if (a > 0) <> (r in ('Encargado', 'Administrador')) then raise exception 'FALLA: % ve $ % de inventario', r, a; end if;
    ms := ms || format(' · inventario %s renglones, %s con costo, $ %s', n, m, a);

    select count(*) into m from public.venta_linea_costo;
    if (m > 0) <> (r = 'Administrador') then raise exception 'FALLA: % ve % costos de ventas', r, m; end if;
    select count(*) into m from public.aumento_precio_linea;
    if (m > 0) <> (r in ('Encargado', 'Administrador')) then raise exception 'FALLA: % ve % aumentos', r, m; end if;

    -- Los reportes de margen: el Administrador los abre con costos; el resto, rechazado.
    begin
      select count(*) into m from jsonb_path_query(public.reporte_ventas(current_date - 30, current_date)::jsonb, '$.**.costo ? (@ > 0)');
      if r <> 'Administrador' or m = 0 then raise exception 'FALLA: % abre Reportes con % costos', r, m; end if;
      select count(*) into m from jsonb_path_query(public.reporte_equipo_vendedores(current_date - 30, current_date, null)::jsonb, '$.**.costo ? (@ > 0)');
      if m = 0 then raise exception 'FALLA: el reporte del equipo no trae costos'; end if;
    exception when others then
      if r = 'Administrador' or sqlerrm like 'FALLA%' then raise; end if;
    end;

    begin
      insert into public.venta_linea_costo values (gen_random_uuid(), 1);
      raise exception 'FALLA: % puede escribir costos', r;
    exception when insufficient_privilege then null;
    end;

    -- El Vendedor carga la venta (como lo manda la PC) y el Cajero la corrige.
    if r = 'Vendedor' then
      insert into public.venta (id, codigo, estado, cliente_id, vendedor_id)
        values (v_venta, 'PRUEBA-COSTOS', 'borrador', v_cliente, v_usuario);
      insert into public.venta_linea (id, venta_id, orden, producto_id, codigo_producto, descripcion, cantidad,
          precio_original, precio_acordado, precio_unitario, alicuota_iva_id, condicion_iva)
        select v_linea, v_venta, 1, p.id, p.codigo, p.nombre_interno, 1, p.precio_venta, p.precio_venta, p.precio_venta,
               p.alicuota_iva_id, 'gravado' from public.producto p where p.id = v_producto;
    elsif r = 'Cajero' then
      perform public.editar_venta_en_caja(v_venta, jsonb_build_array(
        jsonb_build_object('venta_linea_id', v_linea, 'cantidad', 3),
        jsonb_build_object('producto_id', v_otro, 'cantidad', 2)));
      -- Como piden los renglones las PC, con la versión que sea.
      select count(*) into n from (
        select id, venta_id, orden, producto_id, codigo_producto, descripcion, cantidad, precio_original, precio_acordado,
               precio_unitario, motivo_modificacion, alicuota_iva_id, condicion_iva, concepto, actualizado_en
        from public.venta_linea where venta_id = v_venta) x;
      if n <> 2 then raise exception 'FALLA: el Cajero ve % renglones de 2', n; end if;
      -- Dentro de una subtransacción: lo cobrado se deshace y se sigue probando el renglón.
      begin
        insert into public.venta_pago (venta_id, medio_pago_id, importe)
          select v_venta, (select id from public.medio_pago where tipo = 'efectivo' limit 1), total from public.venta where id = v_venta;
        perform public.cobrar_venta(v_venta);
        if (select estado from public.venta where id = v_venta) <> 'cobrada' then raise exception 'FALLA: no se cobró'; end if;
        raise exception 'COBRADA';
      exception when others then
        if sqlerrm <> 'COBRADA' then raise; end if;
        ms := ms || ' · corrigió y cobró';
      end;
    end if;
    reset role;
  end loop;

  -- El costo se guardó, y sólo cambia si cambia el producto.
  select costo into a from public.venta_linea_costo where venta_linea_id = v_linea;
  if a is distinct from v_costo then raise exception 'FALLA: guardó % y era %', a, v_costo; end if;
  if (select count(*) from public.venta_linea_costo c join public.venta_linea l on l.id = c.venta_linea_id
      where l.venta_id = v_venta and l.producto_id = v_otro and c.costo = v_costo_otro) <> 1 then
    raise exception 'FALLA: el renglón agregado en la caja no guardó su costo'; end if;
  update public.producto set costo = v_costo + 1 where id = v_producto;
  update public.venta_linea set cantidad = 4 where id = v_linea;
  select costo into a from public.venta_linea_costo where venta_linea_id = v_linea;
  if a is distinct from v_costo then raise exception 'FALLA: el costo guardado cambió con la cantidad'; end if;
  update public.venta_linea set producto_id = v_otro where id = v_linea;
  select costo into a from public.venta_linea_costo where venta_linea_id = v_linea;
  if a is distinct from v_costo_otro then raise exception 'FALLA: cambió el producto y no el costo'; end if;
  delete from public.venta_linea where id = v_linea;
  if exists (select 1 from public.venta_linea_costo where venta_linea_id = v_linea) then
    raise exception 'FALLA: quedó el costo de un renglón borrado'; end if;

  if has_table_privilege('anon', 'public.venta_linea_costo', 'select')
     or has_function_privilege('anon', 'app.costos_visibles()', 'execute') then
    raise exception 'FALLA: sin sesión se puede leer'; end if;

  raise exception 'PRUEBA OK%', ms;
end $$;
