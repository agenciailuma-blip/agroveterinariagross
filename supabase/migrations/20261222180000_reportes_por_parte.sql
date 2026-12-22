-- ─────────────────────────────────────────────────────────────
-- Reportes separados: la veterinaria y el mayorista (22/12)
--
-- Spec: docs/specs/2026-12-22 Reportes separados - veterinaria y mayorista.md
--
-- Seis funciones de sólo lectura suman un parámetro opcional, `p_parte`:
--   · 'veterinaria': el local y la tienda online;
--   · 'mayorista': las ventas que salieron de un pedido mayorista;
--   · sin él, lo mismo que devolvían hasta hoy. Así las PC con la versión
--     anterior, que no lo mandan, siguen andando igual.
--
-- `reporte_ventas` y `reporte_ventas_por_hora` no cambian: ya dicen el
-- canal de cada renglón y la pantalla los separa.
--
-- No toca tablas ni datos. Se parte de la definición que está en la base y
-- se cambia sólo el filtro; si no es la esperada, corta sin aplicar nada.
-- Con el parámetro nuevo la firma es otra: se borra la vieja en la misma
-- transacción, para que no queden dos funciones con el mismo nombre (la
-- API no sabría a cuál llamar).
--
-- Se puede correr dos veces: la segunda no hace nada.
-- Volver atrás: borrar las seis y volver a correr las migraciones que las
-- crean (20261201150000, 20261221120000, 20261221130000, 20261221140000,
-- 20261221150000 y 20261221170000).
-- ─────────────────────────────────────────────────────────────

do $$
begin
  if to_regclass('public.venta') is null or to_regclass('public.pedido_mayorista') is null then
    raise exception 'Esta no es la base de Gross: no se aplica nada.';
  end if;
end $$;

-- De qué parte del negocio es una venta. Una parte que no existe no
-- devuelve ninguna venta (mejor vacío que mezclado).
--
-- Con permisos propios porque `metricas_de_venta` corre con los de quien
-- mira: alguien que no ve los pedidos mayoristas vería sus ventas como
-- de la veterinaria. Sólo contesta sí o no.
create or replace function app.venta_es_de(p_venta uuid, p_parte text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select case p_parte
    when 'mayorista' then exists (select 1 from public.pedido_mayorista pm where pm.venta_id = p_venta)
    when 'veterinaria' then not exists (select 1 from public.pedido_mayorista pm where pm.venta_id = p_venta)
    else false
  end;
$$;

revoke all on function app.venta_es_de(uuid, text) from public, anon;
grant execute on function app.venta_es_de(uuid, text) to authenticated, service_role;

do $$
declare
  c_filtro constant text := ' and (p_parte is null or app.venta_es_de(v.id, p_parte))';
  c_cobrada constant text := 'v.estado = ''cobrada''';
  r record;
  def text;
  veces int;
  comentario text;
begin
  for r in
    select * from (values
      -- firma vieja, firma nueva, cómo termina la lista de parámetros, cuántas veces filtra las cobradas
      ('public.reporte_ventas_por_dia(date,date)',       'public.reporte_ventas_por_dia(date,date,text)',       'p_hasta date)', 2),
      ('public.reporte_medios_de_pago(date,date)',       'public.reporte_medios_de_pago(date,date,text)',       'p_hasta date)', 2),
      ('public.reporte_productos_juntos(date,date)',     'public.reporte_productos_juntos(date,date,text)',     'p_hasta date)', 1),
      ('public.reporte_equipo_vendedores(date,date)',    'public.reporte_equipo_vendedores(date,date,text)',    'p_hasta date)', 2),
      ('public.reporte_clientes_frecuencia()',           'public.reporte_clientes_frecuencia(text)',            'reporte_clientes_frecuencia()', 1),
      ('public.metricas_de_venta(timestamptz)',          'public.metricas_de_venta(timestamptz,text)',          'DEFAULT now())', 6)
    ) as t(vieja, nueva, fin, esperadas)
  loop
    if to_regprocedure(r.vieja) is null then
      if to_regprocedure(r.nueva) is null then
        raise exception 'Falta la función %.', r.vieja;
      end if;
      continue; -- ya se había aplicado
    end if;

    def := pg_get_functiondef(r.vieja::regprocedure);
    comentario := obj_description(r.vieja::regprocedure, 'pg_proc');

    veces := (length(def) - length(replace(def, c_cobrada, ''))) / length(c_cobrada);
    if veces <> r.esperadas or strpos(def, r.fin) = 0 then
      raise exception 'La definición de % no es la esperada: no se aplica nada.', r.vieja;
    end if;

    -- El parámetro nuevo, al final de la lista (sólo la primera aparición: la firma).
    def := overlay(def placing
      left(r.fin, -1) || case when r.fin like '%()' then '' else ', ' end || 'p_parte text DEFAULT NULL::text)'
      from strpos(def, r.fin) for length(r.fin));

    if r.vieja like '%productos_juntos%' then
      -- Ya dejaba afuera al mayorista: sin parámetro, sigue igual.
      if strpos(def, 'not exists (select 1 from public.pedido_mayorista pm where pm.venta_id = v.id)') = 0 then
        raise exception 'La definición de % no es la esperada: no se aplica nada.', r.vieja;
      end if;
      def := replace(def, 'not exists (select 1 from public.pedido_mayorista pm where pm.venta_id = v.id)',
                          'app.venta_es_de(v.id, coalesce(p_parte, ''veterinaria''))');
    else
      def := replace(def, c_cobrada, c_cobrada || c_filtro);
    end if;

    if r.vieja like '%medios_de_pago%' then
      -- El recibo no es de una venta sino de un cliente: va con la parte del cliente.
      if strpos(def, 'where r.anulado_en is null') = 0 then
        raise exception 'La definición de % no es la esperada: no se aplica nada.', r.vieja;
      end if;
      def := replace(def, 'where r.anulado_en is null',
        'where r.anulado_en is null and (p_parte is null or p_parte in (''mayorista'', ''veterinaria'') and (p_parte = ''mayorista'') = exists ('
        || 'select 1 from public.cliente c where c.id = r.cliente_id and c.mayorista))');
    end if;

    if r.vieja like '%equipo_vendedores%' then
      if strpos(def, 'where v.estado in (''anulada'', ''borrador'')') = 0 then
        raise exception 'La definición de % no es la esperada: no se aplica nada.', r.vieja;
      end if;
      def := replace(def, 'where v.estado in (''anulada'', ''borrador'')',
                          'where v.estado in (''anulada'', ''borrador'')' || c_filtro);
    end if;

    execute 'drop function ' || r.vieja;
    execute def;
    execute format('revoke all on function %s from public, anon', r.nueva);
    execute format('grant execute on function %s to authenticated, service_role', r.nueva);
    execute format('comment on function %s is %L', r.nueva,
      coalesce(comentario || ' ', '') || 'p_parte: veterinaria, mayorista o vacío (todo).');
  end loop;
end $$;

-- La API vuelve a leer las firmas.
notify pgrst, 'reload schema';
