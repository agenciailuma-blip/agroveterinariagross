-- ═══════════════════════════════════════════════════════════════
-- CATEGORÍAS Y SUBCATEGORÍAS
--
-- Lucas (audio del 15/12) quiere armar «Alimentos» → «Alimento seco»,
-- «Alimento húmedo». La tabla categoria es un árbol desde el principio
-- (padre_id) y la API de la tienda ya manda la madre; lo que faltaba
-- era una pantalla y que el resto del sistema entendiera el árbol.
--
-- Tres reglas, decididas el 15/12 (docs/specs/2026-12-15 Pantalla de
-- categorías.md):
--   1. Dos niveles desde la pantalla: categoría y subcategoría.
--   2. Filtrar por «Alimentos» incluye sus subcategorías: prender en la
--      web, «sólo para consultar», el aumento de precios y la cantidad
--      de productos de los avisos. Los reportes ya cortaban por la raíz.
--   3. Lo que se hereda (el aviso de stock y los días de reposición)
--      lo toma la subcategoría de su madre si no tiene uno propio.
--      Sin esto, pasar productos de «Alimentos» a «Alimento seco» les
--      sacaba el aviso sin que nadie lo note.
--
-- Se puede correr más de una vez: todo es create or replace.
-- ═══════════════════════════════════════════════════════════════

do $$
begin
  if to_regclass('public.categoria') is null or to_regclass('public.umbral_stock') is null then
    raise exception 'Esta no es la base del sistema de Gross: no se aplica nada.';
  end if;
end $$;

-- ───────────────────────────────────────────────────────────────
-- Una categoría y todo lo que cuelga de ella
--
-- Se usa como `categoria_id in (select app.categorias_dentro_de(x))`:
-- así el planificador la calcula una sola vez y no por cada producto.
-- Con null no devuelve nada; quien llama decide qué significa «sin
-- categoría elegida».
-- ───────────────────────────────────────────────────────────────
create or replace function app.categorias_dentro_de(p_categoria_id uuid)
returns setof uuid
language sql
stable
set search_path = ''
as $$
  with recursive arbol(id) as (
    select p_categoria_id where p_categoria_id is not null
    union
    select c.id from public.categoria c join arbol a on c.padre_id = a.id
  )
  select id from arbol
$$;

grant execute on function app.categorias_dentro_de(uuid) to authenticated;

-- ───────────────────────────────────────────────────────────────
-- Los días de reposición de una categoría: los suyos o, si no tiene,
-- los de la más cercana hacia arriba.
-- ───────────────────────────────────────────────────────────────
create or replace function app.dias_reposicion_de_categoria(p_categoria_id uuid)
returns integer
language sql
stable
set search_path = ''
as $$
  with recursive subida(id, padre_id, dias, nivel) as (
    select c.id, c.padre_id, c.dias_reposicion, 0
      from public.categoria c where c.id = p_categoria_id
    union all
    select c.id, c.padre_id, c.dias_reposicion, s.nivel + 1
      from public.categoria c join subida s on c.id = s.padre_id
     where s.nivel < 10
  )
  select dias from subida where dias is not null order by nivel limit 1
$$;

-- ───────────────────────────────────────────────────────────────
-- Crear o editar una categoría
--
-- Corre con los permisos de quien la llama: la regla de la tabla
-- (editar productos) es la que decide, igual que con el «+» de la ficha.
--
-- El slug de una subcategoría lleva el de la madre adelante
-- («alimentos-alimento-seco»), como hace el importador: «Adulto» puede
-- colgar de dos madres y el slug es único en toda la tabla. No cambia
-- al renombrar ni al mover: la tienda arma sus enlaces con él.
-- ───────────────────────────────────────────────────────────────
create or replace function public.guardar_categoria(
  p_id       uuid,
  p_nombre   text,
  p_padre_id uuid default null,
  p_orden    integer default null
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_nombre text := nullif(btrim(coalesce(p_nombre, '')), '');
  v_madre  public.categoria;
  v_slug   text;
  v_id     uuid;
  v_igual  text;
begin
  if v_nombre is null then
    raise exception 'Escribí el nombre de la categoría.' using errcode = 'P0001';
  end if;

  if p_padre_id is not null then
    select * into v_madre from public.categoria
     where id = p_padre_id and eliminado_en is null;
    if not found then
      raise exception 'La categoría madre ya no existe.' using errcode = 'P0001';
    end if;
    if v_madre.padre_id is not null then
      raise exception '«%» ya es una subcategoría: no puede tener otras adentro.', v_madre.nombre
        using errcode = 'P0001';
    end if;
    if p_id is not null and p_padre_id = p_id then
      raise exception 'Una categoría no puede ir dentro de sí misma.' using errcode = 'P0001';
    end if;
    if p_id is not null and exists (
      select 1 from public.categoria where padre_id = p_id and eliminado_en is null
    ) then
      raise exception 'Tiene subcategorías: para ponerla dentro de otra, primero sacáselas.'
        using errcode = 'P0001';
    end if;
  end if;

  -- El mismo nombre bajo la misma madre (sin mirar mayúsculas ni acentos).
  select c.nombre into v_igual
    from public.categoria c
   where c.eliminado_en is null
     and c.padre_id is not distinct from p_padre_id
     and app.normalizar_nombre(c.nombre) = app.normalizar_nombre(v_nombre)
     and (p_id is null or c.id <> p_id)
   limit 1;
  if v_igual is not null then
    raise exception 'Ya existe «%»%.', v_igual,
      case when p_padre_id is null then '' else ' dentro de «' || v_madre.nombre || '»' end
      using errcode = 'P0001';
  end if;

  if p_id is null then
    v_slug := case when p_padre_id is null then app.a_slug(v_nombre)
                   else v_madre.slug || '-' || app.a_slug(v_nombre) end;
    if v_slug = '' or v_slug = coalesce(v_madre.slug, '') || '-' then
      raise exception 'El nombre tiene que tener alguna letra o número.' using errcode = 'P0001';
    end if;
    -- Un slug tomado por otra rama (el importador arma rutas largas):
    -- se le agrega un número en vez de rechazar un nombre válido.
    v_igual := v_slug;
    for n in 2..100 loop
      exit when not exists (select 1 from public.categoria where slug = v_slug and eliminado_en is null);
      v_slug := v_igual || '-' || n;
    end loop;

    insert into public.categoria (nombre, slug, padre_id, orden)
    values (
      v_nombre, v_slug, p_padre_id,
      coalesce(p_orden, (select coalesce(max(orden), 0) + 10 from public.categoria
                          where padre_id is not distinct from p_padre_id and eliminado_en is null))
    )
    returning id into v_id;
  else
    update public.categoria
       set nombre = v_nombre,
           padre_id = p_padre_id,
           orden = coalesce(p_orden, orden),
           actualizado_en = now()
     where id = p_id and eliminado_en is null
    returning id into v_id;
    if v_id is null then
      raise exception 'No se pudo guardar: la categoría ya no existe o tu usuario no puede editar productos.'
        using errcode = 'P0001';
    end if;
  end if;

  return v_id;
end;
$$;

grant execute on function public.guardar_categoria(uuid, text, uuid, integer) to authenticated;

-- Cuántos productos tiene cada categoría (la exacta, sin las de abajo):
-- para la pantalla, que suma las subcategorías ella misma.
create or replace function public.productos_por_categoria()
returns table (categoria_id uuid, productos bigint)
language sql
stable
set search_path = ''
as $$
  select p.categoria_id, count(*)
    from public.producto p
   where p.eliminado_en is null and p.categoria_id is not null
   group by p.categoria_id
$$;

grant execute on function public.productos_por_categoria() to authenticated;

-- ───────────────────────────────────────────────────────────────
-- Pasar los productos de una categoría a otra
--
-- Para poder quitar una categoría sin dejar productos colgando. Sólo
-- los de esa categoría exacta: las subcategorías se mueven aparte.
-- ───────────────────────────────────────────────────────────────
create or replace function public.mover_productos_de_categoria(
  p_origen  uuid,
  p_destino uuid
)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_n integer;
begin
  if p_origen is null or p_destino is null or p_origen = p_destino then
    raise exception 'Elegí otra categoría para pasar los productos.' using errcode = 'P0001';
  end if;
  if not exists (select 1 from public.categoria where id = p_destino and eliminado_en is null) then
    raise exception 'La categoría elegida ya no existe.' using errcode = 'P0001';
  end if;

  update public.producto
     set categoria_id = p_destino
   where categoria_id = p_origen;
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

grant execute on function public.mover_productos_de_categoria(uuid, uuid) to authenticated;

-- ───────────────────────────────────────────────────────────────
-- El aviso de stock de una categoría ya quitada
--
-- El aviso pide otro permiso (configurar avisos) que quien quita la
-- categoría puede no tener; sin esto la regla de la tabla saltearía el
-- cambio sin avisar y quedaría un aviso suelto. Sólo actúa sobre una
-- categoría que ya está quitada, así que no sirve para tocar otra cosa.
-- ───────────────────────────────────────────────────────────────
create or replace function app.soltar_aviso_de_categoria_quitada(p_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.umbral_stock
     set eliminado_en = now(), actualizado_en = now()
   where categoria_id = p_id and ambito = 'categoria' and eliminado_en is null
     and exists (select 1 from public.categoria c where c.id = p_id and c.eliminado_en is not null);
$$;

grant execute on function app.soltar_aviso_de_categoria_quitada(uuid) to authenticated;

-- ───────────────────────────────────────────────────────────────
-- Quitar una categoría
--
-- Sólo vacía: sin productos y sin subcategorías. Los dados de baja no
-- la traban (no se ven en ninguna lista): quedan sin categoría. Se
-- marca como quitada, como todo en el sistema, y su aviso de stock se
-- va con ella.
-- ───────────────────────────────────────────────────────────────
create or replace function public.quitar_categoria(p_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_productos integer;
  v_hijas     integer;
begin
  select count(*) into v_productos from public.producto
   where categoria_id = p_id and eliminado_en is null;
  select count(*) into v_hijas from public.categoria where padre_id = p_id and eliminado_en is null;

  if v_hijas > 0 then
    raise exception 'Tiene % subcategoría%: primero quitalas o pasalas a otra.', v_hijas,
      case when v_hijas = 1 then '' else 's' end using errcode = 'P0001';
  end if;
  if v_productos > 0 then
    raise exception 'Tiene % producto%: primero pasalos a otra categoría.', v_productos,
      case when v_productos = 1 then '' else 's' end using errcode = 'P0001';
  end if;

  update public.categoria
     set eliminado_en = now(), actualizado_en = now()
   where id = p_id and eliminado_en is null;
  if not found then
    raise exception 'No se pudo quitar: ya no existe o tu usuario no puede editar productos.'
      using errcode = 'P0001';
  end if;

  update public.producto set categoria_id = null
   where categoria_id = p_id and eliminado_en is not null;

  perform app.soltar_aviso_de_categoria_quitada(p_id);
end;
$$;

grant execute on function public.quitar_categoria(uuid) to authenticated;

-- ───────────────────────────────────────────────────────────────
-- Los que filtran por categoría: ahora con sus subcategorías
-- ───────────────────────────────────────────────────────────────
create or replace function public.contar_productos_para_aumento(
  p_proveedor_id uuid default null,
  p_categoria_id uuid default null
)
returns integer
language sql
stable
set search_path = ''
as $$
  select count(*)::integer
  from public.producto p
  where p.eliminado_en is null
    and p.activo
    and (p_proveedor_id is null or p.proveedor_id = p_proveedor_id)
    and (p_categoria_id is null or p.categoria_id in (select app.categorias_dentro_de(p_categoria_id)));
$$;

create or replace function public.aumentar_precios(
  p_porcentaje   numeric,
  p_proveedor_id uuid default null,
  p_categoria_id uuid default null,
  p_alcance      text default 'precio',
  p_motivo       text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id      uuid;
  v_factor  numeric;
  v_n       integer;
  v_usuario uuid;
begin
  if not app.tiene_permiso('productos.aumentar_precios') then
    raise exception 'No tenes permiso para aumentar precios en masa.';
  end if;

  if p_porcentaje is null or p_porcentaje = 0 then
    raise exception 'El porcentaje tiene que ser distinto de cero.';
  end if;
  if abs(p_porcentaje) > 100 then
    raise exception 'Un aumento de % por ciento es casi seguro un error de tipeo. Si es a proposito, hacelo en dos veces.', p_porcentaje;
  end if;
  if p_alcance not in ('precio', 'costo', 'ambos') then
    raise exception 'Alcance invalido: %.', p_alcance;
  end if;

  if p_proveedor_id is null and p_categoria_id is null
     and coalesce(length(trim(p_motivo)), 0) < 3 then
    raise exception 'Un aumento a TODO el catalogo tiene que decir por que.';
  end if;

  v_usuario := app.usuario_actual_id();
  v_factor  := 1 + p_porcentaje / 100;

  insert into public.aumento_precio
    (proveedor_id, categoria_id, porcentaje, alcance, motivo, aplicado_por)
  values (p_proveedor_id, p_categoria_id, p_porcentaje, p_alcance, nullif(trim(p_motivo), ''), v_usuario)
  returning id into v_id;

  with tocados as (
    select p.id, p.precio_venta, p.costo
    from public.producto p
    where p.eliminado_en is null
      and p.activo
      and (p_proveedor_id is null or p.proveedor_id = p_proveedor_id)
      and (p_categoria_id is null or p.categoria_id in (select app.categorias_dentro_de(p_categoria_id)))
  )
  insert into public.aumento_precio_linea
    (aumento_id, producto_id, precio_anterior, precio_nuevo, costo_anterior, costo_nuevo)
  select v_id, t.id,
         t.precio_venta,
         case when p_alcance in ('precio', 'ambos')
              then round(t.precio_venta * v_factor, 2) else t.precio_venta end,
         t.costo,
         case when p_alcance in ('costo', 'ambos') and t.costo is not null
              then round(t.costo * v_factor, 2) else t.costo end
  from tocados t;

  get diagnostics v_n = row_count;

  update public.producto p
  set precio_venta = l.precio_nuevo,
      costo        = l.costo_nuevo
  from public.aumento_precio_linea l
  where l.aumento_id = v_id and l.producto_id = p.id;

  update public.aumento_precio set productos = v_n where id = v_id;

  return v_id;
end $$;

create or replace function public.definir_solo_consultar_por_clasificacion(
  p_categoria_id uuid,
  p_marca_id     uuid,
  p_consultar    boolean
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare v_ids uuid[];
begin
  if p_categoria_id is null and p_marca_id is null then
    raise exception 'Elegí una categoría o una marca: sin eso se marcarían todos los productos.';
  end if;
  v_ids := array(select p.id from public.producto p where p.eliminado_en is null
      and (p_categoria_id is null or p.categoria_id in (select app.categorias_dentro_de(p_categoria_id)))
      and (p_marca_id is null or p.marca_id = p_marca_id));
  return json_build_object('cambiados', public.definir_solo_consultar(v_ids, p_consultar));
end;
$$;

create or replace function public.definir_venta_online_por_clasificacion(
  p_categoria_id uuid,
  p_marca_id     uuid,
  p_vender       boolean
)
returns json
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_ids       uuid[];
  v_cambiados integer;
  v_sin_salir integer;
begin
  if p_categoria_id is null and p_marca_id is null then
    raise exception 'Elegí una categoría o una marca: sin eso se prenderían todos los productos.';
  end if;

  /*
    Los mismos que muestra la lista con ese filtro: los que no están
    dados de baja, de esa categoría (con sus subcategorías) y esa marca.
    Así la cantidad que se confirma es la que se ve.
  */
  v_ids := array(
    select p.id from public.producto p
    where p.eliminado_en is null
      and (p_categoria_id is null or p.categoria_id in (select app.categorias_dentro_de(p_categoria_id)))
      and (p_marca_id is null or p.marca_id = p_marca_id));

  -- El permiso lo controla la función de adentro, que es la misma que
  -- usa la ficha: una sola regla para prender, se prenda desde donde se prenda.
  v_cambiados := public.definir_venta_online(v_ids, p_vender);

  select count(*) into v_sin_salir
  from app.productos_de_canal(app.canal_de_la_tienda()) pc
  where pc.producto_id = any(v_ids)
    and pc.vender_online
    and pc.motivo is not null;

  return json_build_object('cambiados', v_cambiados, 'sin_salir', v_sin_salir);
end;
$$;

-- Los avisos por categoría: la subcategoría con el nombre de su madre
-- adelante, debajo de ella, y la cantidad de productos con lo de adentro.
-- Suma `madre_id` para que la pantalla diga «usa el de Alimentos» y no
-- «usa el general» cuando hereda: cambia lo que devuelve, por eso se
-- borra y se vuelve a crear.
drop function if exists public.avisos_por_categoria();

create function public.avisos_por_categoria()
returns table (categoria_id uuid, nombre text, productos bigint, bajo numeric, critico numeric, madre_id uuid)
language sql
stable
set search_path = ''
as $$
  select c.id,
         case when m.id is null then c.nombre else m.nombre || ' › ' || c.nombre end,
         (select count(*) from public.producto p
           where p.categoria_id in (select app.categorias_dentro_de(c.id)) and p.eliminado_en is null),
         u.bajo, u.critico, m.id
    from public.categoria c
    left join public.categoria m on m.id = c.padre_id
    left join public.umbral_stock u
      on u.categoria_id = c.id and u.ambito = 'categoria' and u.eliminado_en is null
   where c.eliminado_en is null
   order by coalesce(m.orden, c.orden), coalesce(m.nombre, c.nombre), m.id is not null, c.orden, c.nombre;
$$;

grant execute on function public.avisos_por_categoria() to authenticated;

-- ───────────────────────────────────────────────────────────────
-- vista_stock: el aviso de la categoría se hereda de la madre
--
-- La misma del 09/10; cambia sólo de dónde sale `uc`: el aviso de la
-- categoría del producto o, si no tiene, el de la más cercana hacia
-- arriba. Las categorías son pocas: el árbol se arma una vez por
-- consulta, no por producto.
-- ───────────────────────────────────────────────────────────────
create or replace view public.vista_stock
with (security_invoker = true) as
with recursive subida(categoria_id, origen, nivel) as (
    select c.id, c.id, 0 from categoria c
    union all
    select s.categoria_id, c.padre_id, s.nivel + 1
      from subida s join categoria c on c.id = s.origen
     where c.padre_id is not null and s.nivel < 10
),
aviso_de_categoria as (
    select distinct on (s.categoria_id) s.categoria_id, a.bajo, a.critico
      from subida s
      join umbral_stock a
        on a.categoria_id = s.origen and a.ambito = 'categoria'::text and a.eliminado_en is null
     order by s.categoria_id, s.nivel
)
select p.id as producto_id,
    p.codigo,
    p.nombre_interno,
    p.nombre_publico,
    p.precio_venta,
    p.costo,
    p.margen_sobre_costo,
    case
        when p.costo is null or p.costo <= 0::numeric then null::numeric
        else round((p.precio_venta / p.costo - 1::numeric) * 100::numeric, 2)
    end as margen_real,
    case
        when p.costo is null or p.costo <= 0::numeric or p.margen_sobre_costo is null then null::numeric
        else round((p.precio_venta / p.costo - 1::numeric) * 100::numeric - p.margen_sobre_costo, 2)
    end as desvio_margen,
    case
        when p.costo is null or p.margen_sobre_costo is null then null::numeric
        else round(p.costo * (1::numeric + p.margen_sobre_costo / 100::numeric), 2)
    end as precio_sugerido,
    p.unidad_medida,
    p.alicuota_iva_id,
    p.categoria_id,
    p.marca_id,
    p.activo,
    p.revisado_en,
    p.es_producto_veterinario,
    p.es_fitosanitario,
    coalesce(s.cantidad, 0::numeric) as cantidad,
    s.actualizado_en as stock_actualizado_en,
    u.bajo as umbral_bajo,
    u.critico as umbral_critico,
    case
        when d.disponible < 0::numeric then 'sobrevendido'::text
        when d.disponible <= u.critico then 'critico'::text
        when d.disponible <= u.bajo then 'bajo'::text
        else 'ok'::text
    end as estado,
    p.envase_id,
    p.cantidad_por_envase,
    d.disponible
   from producto p
     left join stock_saldo s on s.producto_id = p.id
     left join umbral_stock up
       on up.producto_id = p.id and up.ambito = 'producto'::text and up.eliminado_en is null
     left join aviso_de_categoria uc on uc.categoria_id = p.categoria_id
     cross join lateral (
       select coalesce(up.bajo, uc.bajo, (select (c.valor #>> '{}'::text[])::numeric
                                            from configuracion c
                                           where c.clave = 'stock.umbral_bajo_general'::text)) as bajo,
              coalesce(up.critico, uc.critico, (select (c.valor #>> '{}'::text[])::numeric
                                                  from configuracion c
                                                 where c.clave = 'stock.umbral_critico_general'::text)) as critico
     ) u
     cross join lateral (
       select case when p.envase_id is null then coalesce(s.cantidad, 0::numeric)
                   else app.disponible_abriendo(p.id) end as disponible
     ) d
  where p.eliminado_en is null;

-- ───────────────────────────────────────────────────────────────
-- Mails de reposición: los días de la subcategoría, o los de su madre
--
-- La misma del 01/12 (mails de la tienda); cambia sólo la línea de la
-- categoría.
-- ───────────────────────────────────────────────────────────────
create or replace function app.planificar_mails_novedades()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reposicion integer := 0;
  v_resena     integer := 0;
  v_otros      integer := 0;
  v_n          integer := 0;
  v_enlace     text;
  v_cupo       integer;
begin
  -- Lo viejo se borra aunque las novedades estén apagadas: lo visto, al mes; los carritos, a la semana.
  delete from public.producto_visto where visto_en < now() - interval '30 days';
  delete from public.carrito_tienda where actualizado_en < now() - interval '7 days';
  -- Los mails de cuenta se guardan 90 días; los de novedades, poco más de un año (lo que
  -- dura la ventana más larga de reposición, para no repetir un recordatorio).
  delete from public.mail_cuenta where creado_en < now() - interval '90 days';
  delete from public.mail_novedad where creado_en < now() - interval '400 days';

  if not app.novedades_activas() then
    return 0;
  end if;

  if not pg_try_advisory_xact_lock(hashtext('app.planificar_mails_novedades')) then
    return 0;
  end if;

  -- Hasta 40 por día: el servicio de correo es el mismo de las facturas y los pedidos.
  select 40 - count(*) into v_cupo
  from public.mail_novedad
  where estado <> 'descartado' and creado_en > now() - interval '1 day';
  if v_cupo <= 0 then
    return 0;
  end if;

  -- Carrito abandonado, segundo recordatorio: unas 20 horas después de que salió el primero.
  -- No lo frena el tope de 3 días, que ya lo ocupó el primero del mismo carrito.
  with candidatos as (
    select * from (
      select distinct on (c.email) c.canal_id, c.carrito, c.email, c.productos, c.enlace, c.actualizado_en
      from public.carrito_tienda c
      where c.etapa = 1
        and c.etapa_en < now() - interval '20 hours'
        and app.acepta_novedades(c.email)
        and exists (select 1 from public.mail_novedad m
                    where m.motivos @> array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/1']
                      and m.estado = 'enviado' and m.enviado_en < now() - interval '20 hours')
        and not exists (select 1 from public.pedido_tienda pt
                        where lower(btrim(pt.email)) = c.email and pt.recibido_en > c.actualizado_en)
      order by c.email, c.actualizado_en desc
    ) x
    order by x.actualizado_en
    limit v_cupo
  ), anotados as (
    insert into public.mail_novedad (email, tipo, productos, motivos, datos)
    select c.email, 'carrito',
           array(select (x ->> 'id')::uuid from jsonb_array_elements(c.productos) x),
           array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/2'],
           jsonb_strip_nulls(jsonb_build_object('etapa', 2, 'enlace', c.enlace))
    from candidatos c
    where not exists (select 1 from public.mail_novedad m
                      where m.motivos @> array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/2'])
    returning email
  )
  update public.carrito_tienda c set etapa = 2, etapa_en = now()
  from candidatos k
  where c.canal_id = k.canal_id and c.carrito = k.carrito;
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- Carrito abandonado, primero (a las 3 horas sin cambios). Uno por dirección por vuelta.
  with candidatos as (
    select * from (
      select distinct on (c.email) c.canal_id, c.carrito, c.email, c.productos, c.enlace, c.actualizado_en
      from public.carrito_tienda c
      where c.etapa = 0
        and c.actualizado_en < now() - interval '3 hours'
        and app.acepta_novedades(c.email)
        and not exists (select 1 from public.pedido_tienda pt
                        where lower(btrim(pt.email)) = c.email and pt.recibido_en > c.actualizado_en)
        and not exists (select 1 from public.mail_novedad m
                        where m.email = c.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      order by c.email, c.actualizado_en desc
    ) x
    order by x.actualizado_en
    limit greatest(v_cupo - v_otros, 0)
  ), anotados as (
    insert into public.mail_novedad (email, tipo, productos, motivos, datos)
    select c.email, 'carrito',
           array(select (x ->> 'id')::uuid from jsonb_array_elements(c.productos) x),
           array['carrito/' || c.carrito || '/' || extract(epoch from c.actualizado_en)::bigint || '/1'],
           jsonb_strip_nulls(jsonb_build_object('etapa', 1, 'enlace', c.enlace))
    from candidatos c
    returning email
  )
  update public.carrito_tienda c set etapa = 1, etapa_en = now()
  from candidatos k
  where c.canal_id = k.canal_id and c.carrito = k.carrito;
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- Segunda bienvenida: a los 3 días de la primera, si no compró. Con destacados.
  insert into public.mail_novedad (email, tipo, productos, motivos)
  select b.email, 'bienvenida_2',
         array(
           select vl.producto_id
           from public.venta_linea vl
           join public.venta v on v.id = vl.venta_id
           where v.estado = 'cobrada' and v.cobrada_en > now() - interval '30 days'
             and vl.producto_id in (select producto_id from app.productos_promocionables())
           group by vl.producto_id
           order by count(distinct v.id) desc, sum(vl.cantidad) desc
           limit 4),
         array['bienvenida_2/' || b.email]
  from public.mail_novedad b
  where b.tipo = 'bienvenida' and b.estado = 'enviado'
    and b.enviado_en between now() - interval '5 days' and now() - interval '3 days'
    and app.acepta_novedades(b.email)
    and not exists (select 1 from public.mail_novedad m where m.motivos @> array['bienvenida_2/' || b.email])
    and not exists (select 1 from app.compras_con_mail() c where c.email = b.email and c.fecha > b.enviado_en)
    and not exists (select 1 from public.pedido_tienda pt
                    where lower(btrim(pt.email)) = b.email and pt.recibido_en > b.enviado_en)
    and not exists (select 1 from public.mail_novedad m
                    where m.email = b.email and m.id <> b.id and m.estado <> 'descartado'
                      and m.creado_en > now() - interval '3 days')
  limit greatest(v_cupo - v_otros, 0);
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  -- ¿Seguís interesado? Lo que miró hace 1 a 3 días y no compró; uno por semana por persona.
  with vistos as (
    select distinct on (pv.email) pv.email, pv.producto_id
    from public.producto_visto pv
    where pv.visto_en between now() - interval '3 days' and now() - interval '1 day'
      and pv.producto_id in (select producto_id from app.productos_promocionables())
      and app.acepta_novedades(pv.email)
      and not exists (select 1 from public.carrito_tienda c where c.email = pv.email)
      and not exists (select 1 from public.pedido_tienda pt
                      where lower(btrim(pt.email)) = pv.email and pt.recibido_en > pv.visto_en)
    order by pv.email, pv.visto_en desc
  )
  insert into public.mail_novedad (email, tipo, productos, motivos)
  select v.email, 'visto', array[v.producto_id], array['visto/' || v.email || '/' || v.producto_id]
  from vistos v
  where not exists (select 1 from public.mail_novedad m
                    where m.email = v.email and m.tipo = 'visto' and m.creado_en > now() - interval '7 days')
    and not exists (select 1 from public.mail_novedad m
                    where m.email = v.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
    and not exists (select 1 from public.mail_novedad m
                    where m.motivos @> array['visto/' || v.email || '/' || v.producto_id]
                      and m.creado_en > now() - interval '30 days')
  limit greatest(v_cupo - v_otros, 0);
  get diagnostics v_n = row_count;
  v_otros := v_otros + v_n;

  v_cupo := v_cupo - v_otros;

  -- Reposición y reseña, como en la primera etapa.
  if v_cupo > 0 then
    with compras as (
      select * from app.compras_con_mail()
    ),
    lineas as (
      select c.email, c.venta_id, c.fecha, vl.producto_id,
             coalesce(p.dias_reposicion, cat.dias_reposicion) as dias
      from compras c
      join public.venta_linea vl on vl.venta_id = c.venta_id
      join public.producto p on p.id = vl.producto_id
      left join lateral (select app.dias_reposicion_de_categoria(p.categoria_id) as dias_reposicion) cat on true
      where vl.cantidad > 0
        and p.activo
        and p.eliminado_en is null
        and not p.requiere_receta
        and not p.es_fitosanitario
        and coalesce(p.dias_reposicion, cat.dias_reposicion) is not null
    ),
    vencen as (
      select l.email, l.producto_id, 'reposicion/' || l.venta_id || '/' || l.producto_id as motivo
      from lineas l
      where now() between l.fecha + make_interval(days => greatest(l.dias - 5, l.dias / 2))
                      and l.fecha + make_interval(days => l.dias + 2)
        and not exists (
          select 1 from lineas l2
          where l2.email = l.email and l2.producto_id = l.producto_id and l2.fecha > l.fecha)
        and not exists (
          select 1 from public.mail_novedad m
          where m.motivos @> array['reposicion/' || l.venta_id || '/' || l.producto_id])
    ),
    por_persona as (
      select v.email, array_agg(distinct v.producto_id) as productos, array_agg(v.motivo) as motivos
      from vencen v
      where app.acepta_novedades(v.email)
        and not exists (
              select 1 from public.mail_novedad m
              where m.email = v.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      group by v.email
      order by v.email
      limit least(50, v_cupo)
    )
    insert into public.mail_novedad (email, tipo, productos, motivos)
    select email, 'reposicion', productos, motivos from por_persona;
    get diagnostics v_reposicion = row_count;
  end if;

  v_enlace := nullif(app.config_texto('novedades.enlace_resena'), '');

  if v_enlace is not null and v_reposicion < least(50, v_cupo) then
    with ultima as (
      select distinct on (c.email) c.email, c.venta_id
      from app.compras_con_mail() c
      where c.fecha between now() - interval '14 days' and now() - interval '7 days'
      order by c.email, c.fecha desc
    )
    insert into public.mail_novedad (email, tipo, motivos)
    select u.email, 'resena', array['resena/' || u.venta_id]
    from ultima u
    where app.acepta_novedades(u.email)
      and not exists (
            select 1 from public.mail_novedad m
            where m.email = u.email and m.estado <> 'descartado' and m.creado_en > now() - interval '3 days')
      and not exists (
            select 1 from public.mail_novedad m
            where m.email = u.email and m.tipo = 'resena' and m.estado <> 'descartado'
              and m.creado_en > now() - interval '90 days')
      and not exists (
            select 1 from public.mail_novedad m where m.motivos @> array['resena/' || u.venta_id])
    order by u.email
    limit least(50, v_cupo) - v_reposicion;
    get diagnostics v_resena = row_count;
  end if;

  if v_reposicion + v_resena + v_otros > 0 then
    perform app.avisar_mails_novedades();
  end if;

  return v_reposicion + v_resena + v_otros;
end;
$$;

revoke all on function app.planificar_mails_novedades() from public, anon, authenticated;

-- Las nuevas, sólo para quien inició sesión.
revoke execute on function app.categorias_dentro_de(uuid) from public, anon;
revoke execute on function app.dias_reposicion_de_categoria(uuid) from public, anon, authenticated;
revoke execute on function public.guardar_categoria(uuid, text, uuid, integer) from public, anon;
revoke execute on function public.mover_productos_de_categoria(uuid, uuid) from public, anon;
revoke execute on function public.quitar_categoria(uuid) from public, anon;
revoke execute on function public.avisos_por_categoria() from public, anon;
revoke execute on function public.productos_por_categoria() from public, anon;
revoke execute on function app.soltar_aviso_de_categoria_quitada(uuid) from public, anon;
