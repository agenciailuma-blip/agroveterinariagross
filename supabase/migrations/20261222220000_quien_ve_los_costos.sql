-- Quién puede ver los costos, paso 1 (spec «2026-12-22 Quién puede ver los costos»).
--
-- Ve costos quien tiene «Ver reportes» o «Ver compras». El costo guardado en
-- cada venta, sólo «Ver reportes».
--
-- 1. El costo de cada renglón de venta pasa de una columna de venta_linea a su
--    propia tabla. No alcanza con quitar la lectura de la columna:
--    editar_venta_en_caja lee el renglón entero con los permisos del cajero.
-- 2. Stock e Inventario entregan el costo vacío a quien no puede verlo. Quedan
--    las mismas columnas, que las versiones instaladas piden por su nombre.
-- 3. El historial de aumentos de precio, que guarda costos, pide lo mismo.
--
-- Falta el paso 3 de la spec: producto.costo se sigue leyendo directo hasta que
-- todas las PC tengan la versión que no lo pide.
--
-- Volver atrás: alter table venta_linea add column costo numeric; completarla
-- desde venta_linea_costo con los triggers apagados (como en 20261221140000);
-- volver a crear app.costo_del_renglon y su trigger de esa migración; en los dos
-- reportes, lc.costo → l.costo y sin el join a venta_linea_costo; y en las
-- vistas, el costo de producto. No se borra ningún costo.

set local lock_timeout = '5s';
-- De entrada y exclusivo: nadie carga ventas entre la copia del costo y el cambio
-- de trigger, y no se cruza con una caja que esté corrigiendo una venta.
lock table public.venta_linea in access exclusive mode;

-- ─── 0. La regla ───

create or replace function app.puede_ver_costos()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.tiene_permiso('reportes.ver') or app.tiene_permiso('compras.ver')
$$;

revoke all on function app.puede_ver_costos() from public, anon;
grant execute on function app.puede_ver_costos() to authenticated, service_role;

-- Los costos cargados, o nada si no se pueden ver. El permiso se mira una sola
-- vez por consulta y no por producto.
create or replace function app.costos_visibles()
returns table (producto_id uuid, costo numeric, margen_sobre_costo numeric)
language sql
stable
security definer
set search_path = ''
rows 300
as $$
  select p.id, p.costo, p.margen_sobre_costo
  from public.producto p
  where (select app.puede_ver_costos())
    and (p.costo is not null or p.margen_sobre_costo is not null)
$$;

revoke all on function app.costos_visibles() from public, anon;
grant execute on function app.costos_visibles() to authenticated, service_role;

-- ─── 1. El costo de cada renglón de venta ───

create table public.venta_linea_costo (
  venta_linea_id uuid primary key references public.venta_linea (id) on delete cascade,
  costo numeric not null
);

comment on table public.venta_linea_costo is
  'Costo unitario (con IVA) del producto cuando se cargó el renglón. Lo completa la base; sin fila = el producto no tenía costo. Se lee con «Ver reportes».';

alter table public.venta_linea_costo enable row level security;
revoke all on public.venta_linea_costo from public, anon, authenticated;
grant select on public.venta_linea_costo to authenticated;

create policy venta_linea_costo_select on public.venta_linea_costo
  for select to authenticated
  using ((select app.tiene_permiso('reportes.ver')));

insert into public.venta_linea_costo (venta_linea_id, costo)
select l.id, l.costo from public.venta_linea l where l.costo is not null;

drop trigger venta_linea_costo on public.venta_linea;

create or replace function app.costo_del_renglon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_costo numeric;
begin
  -- Se guarda al cargar el renglón y no se toca más, salvo que cambie el producto.
  select nullif(p.costo, 0) into v_costo from public.producto p where p.id = new.producto_id;
  if v_costo is null then
    delete from public.venta_linea_costo where venta_linea_id = new.id;
  else
    insert into public.venta_linea_costo (venta_linea_id, costo)
    values (new.id, v_costo)
    on conflict (venta_linea_id) do update set costo = excluded.costo;
  end if;
  return null;
end;
$$;

revoke all on function app.costo_del_renglon() from public, anon, authenticated;

create trigger venta_linea_costo_alta
  after insert on public.venta_linea
  for each row execute function app.costo_del_renglon();

create trigger venta_linea_costo_cambio
  after update on public.venta_linea
  for each row when (new.producto_id is distinct from old.producto_id)
  execute function app.costo_del_renglon();

-- Los dos reportes de margen: se reescribe la definición vigente cambiando sólo
-- de dónde sale el costo. Si el texto no es el esperado, falla todo junto.
do $$
declare
  f text;
  def text;
  nueva text;
  junta constant text := 'join public.venta_linea l on l.id = m.linea_id';
begin
  foreach f in array array['public.reporte_ventas(date,date)', 'public.reporte_equipo_vendedores(date,date,text)'] loop
    def := pg_get_functiondef(f::regprocedure);
    if (length(def) - length(replace(def, junta, ''))) / length(junta) <> 1 then
      raise exception 'No se pudo cambiar el costo en %: la definición no es la esperada.', f;
    end if;
    nueva := replace(def, junta, junta || E'\n      left join public.venta_linea_costo lc on lc.venta_linea_id = l.id');
    nueva := replace(nueva, 'nullif(l.costo, 0) as costo', 'nullif(lc.costo, 0) as costo');
    nueva := replace(nueva, 'p.rubro_arca_id, t.canal, t.facturado, l.costo', 'p.rubro_arca_id, t.canal, t.facturado, lc.costo');
    nueva := replace(nueva, 'r.raiz_nombre, l.costo', 'r.raiz_nombre, lc.costo');
    if (length(nueva) - length(replace(nueva, 'lc.costo', ''))) / length('lc.costo') <> 2 then
      raise exception 'No se pudo cambiar el costo en %: la definición no es la esperada.', f;
    end if;
    execute nueva;
  end loop;
end;
$$;

alter table public.venta_linea drop column costo;

-- ─── 2. Stock e Inventario ───
-- vista_stock_por_deposito toma el costo de vista_stock: no hace falta tocarla.

do $$
declare
  def text;
  nueva text;
begin
  -- Stock
  def := pg_get_viewdef('public.vista_stock'::regclass);
  if (length(def) - length(replace(def, 'WHERE (p.eliminado_en IS NULL);', ''))) = 0 then
    raise exception 'vista_stock no es la esperada.';
  end if;
  nueva := replace(def, 'p.costo', 'cv.costo');
  nueva := replace(nueva, 'p.margen_sobre_costo', 'cv.margen_sobre_costo');
  nueva := replace(nueva, E'    cv.costo,\n', E'    cv.costo::numeric(14,4) AS costo,\n');
  nueva := replace(nueva, E'    cv.margen_sobre_costo,\n', E'    cv.margen_sobre_costo::numeric(7,2) AS margen_sobre_costo,\n');
  nueva := replace(nueva, 'WHERE (p.eliminado_en IS NULL);',
    'LEFT JOIN app.costos_visibles() cv ON cv.producto_id = p.id WHERE (p.eliminado_en IS NULL);');
  execute 'create or replace view public.vista_stock with (security_invoker = true) as ' || nueva;

  -- Los renglones de una toma de inventario
  def := pg_get_viewdef('public.vista_inventario_linea'::regclass);
  nueva := replace(def, 'p.costo', 'cv.costo');
  nueva := replace(nueva, E'    cv.costo,\n', E'    cv.costo::numeric(14,4) AS costo,\n');
  nueva := rtrim(rtrim(nueva), ';') || ' LEFT JOIN app.costos_visibles() cv ON cv.producto_id = p.id';
  execute 'create or replace view public.vista_inventario_linea with (security_invoker = true) as ' || nueva;

  -- Las tomas
  def := pg_get_viewdef('public.vista_inventario'::regclass);
  nueva := replace(def, 'p.costo', 'cv.costo');
  nueva := replace(nueva, 'JOIN producto p ON ((p.id = l.producto_id))',
    'JOIN producto p ON ((p.id = l.producto_id)) LEFT JOIN app.costos_visibles() cv ON cv.producto_id = p.id');
  execute 'create or replace view public.vista_inventario with (security_invoker = true) as ' || nueva;

  if (select count(*) from pg_views
       where schemaname = 'public' and viewname in ('vista_stock', 'vista_inventario_linea', 'vista_inventario')
         and definition ~ 'costos_visibles' and definition !~ '\mp\.(costo|margen_sobre_costo)\M') <> 3 then
    raise exception 'Alguna vista quedó leyendo el costo de producto.';
  end if;
end;
$$;

-- ─── 3. El historial de aumentos ───

alter policy aumento_precio_linea_select on public.aumento_precio_linea
  using ((select app.tiene_permiso('productos.ver')) and (select app.puede_ver_costos()));

notify pgrst, 'reload schema';
