-- Prueba de 20261203150000_listas_por_paginas.sql.
-- Se corre en el mismo envío, DESPUÉS de la migración, y termina con un
-- error a propósito para deshacer todo (si no hay error, algo falló).

do $$
declare
  primeros text[];
  n_con bigint;
begin
  -- Orden natural del código: 1, 2, 3 (antes: 1, 10, 100).
  select array_agg(codigo) into primeros from (
    select v.codigo from public.vista_stock v order by public.orden_codigo(v) nulls last limit 3
  ) x;
  if primeros is distinct from array['1', '2', '3'] then
    raise exception 'FALLA orden natural: %', primeros;
  end if;

  -- Lo vacío va al final.
  if public.texto_para_ordenar('   ') is not null or public.texto_para_ordenar('A   B ') <> 'A B' then
    raise exception 'FALLA texto_para_ordenar';
  end if;
  if 'AB 9'::public.texto_natural >= 'AB 10'::public.texto_natural then
    raise exception 'FALLA AB 9 < AB 10';
  end if;
  if 'álvarez'::public.texto_natural >= 'Benítez'::public.texto_natural then
    raise exception 'FALLA acentos y mayúsculas';
  end if;

  -- Ninguna función de listado conserva el tope fijo.
  if exists (
    select 1 from pg_proc p
    where p.pronamespace = 'public'::regnamespace
      and p.proname in ('mayorista_pedidos', 'mayorista_ordenes_recibo', 'pedidos_web')
      and p.prosrc ilike '%limit 300%'
  ) then
    raise exception 'FALLA quedó un limit 300';
  end if;

  -- Sin tope pedido, sin corte; con el tope de la app vieja, lo mismo de antes.
  -- (Las funciones piden permisos de usuario: se mira el texto.)
  select count(*) into n_con from pg_proc p
  where p.pronamespace = 'public'::regnamespace
    and p.proname in ('listar_recibos', 'ordenes_internas', 'pedidos_a_proveedores', 'registro_de_auditoria', 'movimientos_de_producto')
    and p.prosrc ilike '%limit case when p_limite is null then null else%';
  if n_con <> 5 then
    raise exception 'FALLA los topes opcionales: %', n_con;
  end if;

  raise exception 'PRUEBA OK (se deshace todo). Funciones sin tope fijo: %', n_con;
end $$;
