-- ═══════════════════════════════════════════════════════════════
-- LISTAS POR PÁGINAS (spec 2026-12-03 «Listas por páginas»)
--
-- Las listas largas van de a 50 y la base trae sólo la página, ordenada
-- sobre todos los registros. Para eso:
--
-- 1. ORDEN NATURAL. La base ordenaba «1, 10, 100, 1000, 1001, 101…» por
--    código; la pantalla ordena «1, 2, 3…, 10». Un dominio de texto con
--    una intercalación que lee los números como números, y columnas
--    calculadas `orden_codigo` / `orden_nombre` (sin espacios de más,
--    lo vacío como nada para que vaya al final) que la app usa para
--    ordenar. No cambia ningún dato guardado ni ninguna columna.
--
-- 2. SIN TOPES FIJOS. Ocho funciones de listado cortaban adentro
--    (300, o lo que pidiera la app hasta 500 / 1000 / 5000). Se saca el
--    corte cuando la app no pide tope (`p_limite` nulo) y la página la
--    pide la app con `.range()`. Las versiones viejas de la app, que
--    mandan su tope, siguen recibiendo lo mismo de antes. Se cambia sólo
--    la línea del tope, sobre el texto vivo de cada función, y se frena
--    si esa línea no está como se espera.
-- ═══════════════════════════════════════════════════════════════

-- ─── 1. Orden natural ───

do $$
begin
  if not exists (select 1 from pg_collation where collname = 'natural' and collnamespace = 'public'::regnamespace) then
    create collation public.natural (provider = icu, locale = 'und-u-kn-true');
  end if;
  if not exists (select 1 from pg_type where typname = 'texto_natural' and typnamespace = 'public'::regnamespace) then
    create domain public.texto_natural as text collate public.natural;
  end if;
end $$;

comment on domain public.texto_natural is
  'Texto que se ordena como lo ve la gente: los números adentro, como números («9» antes que «10»). Para las columnas orden_*.';

-- Un texto para ordenar: un solo espacio entre palabras, y vacío = nada.
create or replace function public.texto_para_ordenar(p text)
returns public.texto_natural
language sql
immutable
set search_path = ''
as $$ select nullif(btrim(regexp_replace(coalesce(p, ''), '\s+', ' ', 'g')), '')::public.texto_natural $$;

-- Columnas calculadas (PostgREST las ofrece como columnas para ordenar).
create or replace function public.orden_codigo(public.vista_stock) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.codigo) $$;
create or replace function public.orden_nombre(public.vista_stock) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.nombre_interno) $$;

create or replace function public.orden_codigo(public.vista_stock_por_deposito) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.codigo) $$;
create or replace function public.orden_nombre(public.vista_stock_por_deposito) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.nombre_interno) $$;

create or replace function public.orden_codigo(public.producto) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.codigo) $$;
create or replace function public.orden_nombre(public.producto) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.nombre_interno) $$;

create or replace function public.orden_codigo(public.cliente) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.codigo) $$;
create or replace function public.orden_nombre(public.cliente) returns public.texto_natural
language sql stable set search_path = '' as $$ select public.texto_para_ordenar($1.nombre) $$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.texto_para_ordenar(text)',
    'public.orden_codigo(public.vista_stock)', 'public.orden_nombre(public.vista_stock)',
    'public.orden_codigo(public.vista_stock_por_deposito)', 'public.orden_nombre(public.vista_stock_por_deposito)',
    'public.orden_codigo(public.producto)', 'public.orden_nombre(public.producto)',
    'public.orden_codigo(public.cliente)', 'public.orden_nombre(public.cliente)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;

-- ─── 2. Sin topes fijos ───

do $$
declare
  cambio record;
  definicion text;
  nueva text;
begin
  for cambio in
    select * from (values
      ('public.listar_recibos(text, integer, date, date, text, text, text)',
       'limit greatest(1, least(coalesce(p_limite, 200), 1000));',
       'limit case when p_limite is null then null else greatest(1, least(p_limite, 1000)) end;'),
      ('public.ordenes_internas(text, integer)',
       'limit greatest(1, least(coalesce(p_limite, 100), 500));',
       'limit case when p_limite is null then null else greatest(1, least(p_limite, 500)) end;'),
      ('public.pedidos_a_proveedores(text, integer)',
       'limit greatest(1, least(coalesce(p_limite, 100), 500));',
       'limit case when p_limite is null then null else greatest(1, least(p_limite, 500)) end;'),
      ('public.registro_de_auditoria(timestamp with time zone, timestamp with time zone, uuid, text, text, integer)',
       'limit least(greatest(coalesce(p_limite, 500), 1), 5000);',
       'limit case when p_limite is null then null else least(greatest(p_limite, 1), 5000) end;'),
      ('public.mayorista_pedidos(text, date, date, text, text)',
       E'order by pm.recibido_en desc\n  limit 300;',
       E'order by pm.recibido_en desc;'),
      ('public.mayorista_ordenes_recibo(text)',
       E'\n  limit 300;',
       E';'),
      ('public.pedidos_web(text)',
       'order by p.recibido_en desc limit 300;',
       'order by p.recibido_en desc;'),
      ('public.movimientos_de_producto(uuid, uuid, integer)',
       'limit greatest(1, least(coalesce(p_limite, 100), 1000));',
       'limit case when p_limite is null then null else greatest(1, least(p_limite, 1000)) end;')
    ) as t(funcion, antes, despues)
  loop
    definicion := pg_get_functiondef(cambio.funcion::regprocedure);
    if (length(definicion) - length(replace(definicion, cambio.antes, ''))) / length(cambio.antes) <> 1 then
      raise exception 'La línea del tope de % no está como se esperaba: no se toca nada.', cambio.funcion;
    end if;
    nueva := replace(definicion, cambio.antes, cambio.despues);
    execute nueva;
  end loop;
end $$;

-- Que la API vea las columnas calculadas nuevas sin esperar.
notify pgrst, 'reload schema';
