-- Cómo estaba la base antes de 20261215120000_categorias_y_subcategorias.sql
-- (sacado de producción el 15/12, justo antes de aplicarla).
-- Para volver atrás: correr este archivo entero. No toca datos; las
-- subcategorías que se hayan creado quedan, pero se filtran como antes.
-- La definición vieja de app.planificar_mails_novedades es la de
-- 20261201170000_mails_de_la_tienda.sql (verificado idéntico): se vuelve
-- a crear desde ese archivo.

drop function if exists public.guardar_categoria(uuid, text, uuid, integer);
drop function if exists public.productos_por_categoria();
drop function if exists public.mover_productos_de_categoria(uuid, uuid);
drop function if exists public.quitar_categoria(uuid);
drop function if exists app.soltar_aviso_de_categoria_quitada(uuid);

drop function if exists public.avisos_por_categoria();
CREATE OR REPLACE FUNCTION public.avisos_por_categoria()
 RETURNS TABLE(categoria_id uuid, nombre text, productos bigint, bajo numeric, critico numeric)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select c.id, c.nombre,
         (select count(*) from public.producto p
           where p.categoria_id = c.id and p.eliminado_en is null),
         u.bajo, u.critico
    from public.categoria c
    left join public.umbral_stock u
      on u.categoria_id = c.id and u.ambito = 'categoria' and u.eliminado_en is null
   where c.eliminado_en is null
   order by c.orden, c.nombre;
$function$;
grant execute on function public.avisos_por_categoria() to authenticated;

CREATE OR REPLACE FUNCTION public.contar_productos_para_aumento(p_proveedor_id uuid DEFAULT NULL::uuid, p_categoria_id uuid DEFAULT NULL::uuid)
 RETURNS integer
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
  select count(*)::integer
  from public.producto p
  where p.eliminado_en is null
    and p.activo
    and (p_proveedor_id is null or p.proveedor_id = p_proveedor_id)
    and (p_categoria_id is null or p.categoria_id = p_categoria_id);
$function$;

CREATE OR REPLACE FUNCTION public.aumentar_precios(p_porcentaje numeric, p_proveedor_id uuid DEFAULT NULL::uuid, p_categoria_id uuid DEFAULT NULL::uuid, p_alcance text DEFAULT 'precio'::text, p_motivo text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_id      uuid;
  v_factor  numeric;
  v_n       integer;
  v_usuario uuid;
begin
  -- El permiso se verifica ACA porque la funcion corre como duenia y
  -- la RLS ya no la frena. Es lo primero de todo a proposito.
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
      and (p_categoria_id is null or p.categoria_id = p_categoria_id)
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
end $function$;

CREATE OR REPLACE FUNCTION public.definir_venta_online_por_clasificacion(p_categoria_id uuid, p_marca_id uuid, p_vender boolean)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_ids       uuid[];
  v_cambiados integer;
  v_sin_salir integer;
begin
  if p_categoria_id is null and p_marca_id is null then
    raise exception 'Elegí una categoría o una marca: sin eso se prenderían todos los productos.';
  end if;

  v_ids := array(
    select p.id from public.producto p
    where p.eliminado_en is null
      and (p_categoria_id is null or p.categoria_id = p_categoria_id)
      and (p_marca_id is null or p.marca_id = p_marca_id));

  v_cambiados := public.definir_venta_online(v_ids, p_vender);

  select count(*) into v_sin_salir
  from app.productos_de_canal(app.canal_de_la_tienda()) pc
  where pc.producto_id = any(v_ids)
    and pc.vender_online
    and pc.motivo is not null;

  return json_build_object('cambiados', v_cambiados, 'sin_salir', v_sin_salir);
end;
$function$;

CREATE OR REPLACE FUNCTION public.definir_solo_consultar_por_clasificacion(p_categoria_id uuid, p_marca_id uuid, p_consultar boolean)
 RETURNS json
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare v_ids uuid[];
begin
  if p_categoria_id is null and p_marca_id is null then
    raise exception 'Elegí una categoría o una marca: sin eso se marcarían todos los productos.';
  end if;
  v_ids := array(select p.id from public.producto p where p.eliminado_en is null
      and (p_categoria_id is null or p.categoria_id = p_categoria_id) and (p_marca_id is null or p.marca_id = p_marca_id));
  return json_build_object('cambiados', public.definir_solo_consultar(v_ids, p_consultar));
end;
$function$;

create or replace view public.vista_stock with (security_invoker=true) as
 SELECT p.id AS producto_id,
    p.codigo,
    p.nombre_interno,
    p.nombre_publico,
    p.precio_venta,
    p.costo,
    p.margen_sobre_costo,
        CASE
            WHEN p.costo IS NULL OR p.costo <= 0::numeric THEN NULL::numeric
            ELSE round((p.precio_venta / p.costo - 1::numeric) * 100::numeric, 2)
        END AS margen_real,
        CASE
            WHEN p.costo IS NULL OR p.costo <= 0::numeric OR p.margen_sobre_costo IS NULL THEN NULL::numeric
            ELSE round((p.precio_venta / p.costo - 1::numeric) * 100::numeric - p.margen_sobre_costo, 2)
        END AS desvio_margen,
        CASE
            WHEN p.costo IS NULL OR p.margen_sobre_costo IS NULL THEN NULL::numeric
            ELSE round(p.costo * (1::numeric + p.margen_sobre_costo / 100::numeric), 2)
        END AS precio_sugerido,
    p.unidad_medida,
    p.alicuota_iva_id,
    p.categoria_id,
    p.marca_id,
    p.activo,
    p.revisado_en,
    p.es_producto_veterinario,
    p.es_fitosanitario,
    COALESCE(s.cantidad, 0::numeric) AS cantidad,
    s.actualizado_en AS stock_actualizado_en,
    u.bajo AS umbral_bajo,
    u.critico AS umbral_critico,
        CASE
            WHEN d.disponible < 0::numeric THEN 'sobrevendido'::text
            WHEN d.disponible <= u.critico THEN 'critico'::text
            WHEN d.disponible <= u.bajo THEN 'bajo'::text
            ELSE 'ok'::text
        END AS estado,
    p.envase_id,
    p.cantidad_por_envase,
    d.disponible
   FROM public.producto p
     LEFT JOIN public.stock_saldo s ON s.producto_id = p.id
     LEFT JOIN public.umbral_stock up ON up.producto_id = p.id AND up.ambito = 'producto'::text AND up.eliminado_en IS NULL
     LEFT JOIN public.umbral_stock uc ON uc.categoria_id = p.categoria_id AND uc.ambito = 'categoria'::text AND uc.eliminado_en IS NULL
     CROSS JOIN LATERAL ( SELECT COALESCE(up.bajo, uc.bajo, ( SELECT (c.valor #>> '{}'::text[])::numeric AS "numeric"
                   FROM public.configuracion c
                  WHERE c.clave = 'stock.umbral_bajo_general'::text)) AS bajo,
            COALESCE(up.critico, uc.critico, ( SELECT (c.valor #>> '{}'::text[])::numeric AS "numeric"
                   FROM public.configuracion c
                  WHERE c.clave = 'stock.umbral_critico_general'::text)) AS critico) u
     CROSS JOIN LATERAL ( SELECT
                CASE
                    WHEN p.envase_id IS NULL THEN COALESCE(s.cantidad, 0::numeric)
                    ELSE app.disponible_abriendo(p.id)
                END AS disponible) d
  WHERE p.eliminado_en IS NULL;

drop function if exists app.categorias_dentro_de(uuid);
drop function if exists app.dias_reposicion_de_categoria(uuid);
-- Y después: app.planificar_mails_novedades desde 20261201170000_mails_de_la_tienda.sql.
