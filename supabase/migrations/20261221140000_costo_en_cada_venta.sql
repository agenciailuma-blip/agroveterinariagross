-- El costo en cada venta (pedido del 21/12, spec «2026-12-21 Costo en cada venta»).
--
-- Hasta ahora el margen de los reportes usaba el costo de HOY de cada producto:
-- con precios que suben, una venta vieja aparecía con menos margen del que tuvo.
-- Desde acá cada renglón guarda el costo que tenía el producto al venderse.
--
-- 1. Columna venta_linea.costo, que completa la base sola (no la manda la caja,
--    así no cambian las PC del mostrador). Una venta hecha sin internet toma el
--    costo del momento en que sube.
-- 2. Los renglones que ya existían se completan con el costo del producto en el
--    momento en que se cargó el renglón, sacado del registro de auditoría (guarda
--    cada cambio de costo con su valor anterior desde antes del 25/11, cuando
--    empezaron las ventas).
-- 3. reporte_ventas y reporte_equipo_vendedores pasan a usar el costo guardado.
--    reporte_mercaderia no cambia: valoriza el stock, y para eso va el de hoy.
--
-- Volver atrás: volver a correr las definiciones anteriores de los dos reportes
-- (reporte_ventas en 20261201120000, reporte_equipo_vendedores en 20261221120000), drop trigger venta_linea_costo,
-- drop function app.costo_del_renglon(), alter table venta_linea drop column costo.

alter table public.venta_linea add column if not exists costo numeric;

comment on column public.venta_linea.costo is
  'Costo unitario (con IVA) del producto cuando se cargó el renglón. Lo completa la base; null = el producto no tenía costo.';

-- ─── 1. Los renglones nuevos ───

create or replace function app.costo_del_renglon()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- Siempre lo pone la base: lo que mande la caja se ignora.
  if tg_op = 'UPDATE' and new.producto_id is not distinct from old.producto_id then
    new.costo := old.costo;
  else
    new.costo := (select nullif(p.costo, 0) from public.producto p where p.id = new.producto_id);
  end if;
  return new;
end;
$$;

revoke all on function app.costo_del_renglon() from public, anon, authenticated;

drop trigger if exists venta_linea_costo on public.venta_linea;
create trigger venta_linea_costo
  before insert or update on public.venta_linea
  for each row execute function app.costo_del_renglon();

-- ─── 2. Los renglones que ya existían ───
-- El costo en un momento T es el valor ANTERIOR del primer cambio de costo
-- posterior a T (que puede ser «sin costo», si se cargó después de vender: ese
-- renglón queda sin costo, como uno nuevo); si el producto no cambió de costo
-- después, es el de hoy.
-- El candado de ventas cobradas, la fecha de actualización (que haría bajar de
-- nuevo todos los renglones a las PC) y el recálculo de totales se apagan sólo
-- mientras se completa esta columna: no se toca ningún otro dato.

alter table public.venta_linea disable trigger venta_linea_protegida;
alter table public.venta_linea disable trigger venta_linea_actualizado_en;
alter table public.venta_linea disable trigger venta_linea_totales;
alter table public.venta_linea disable trigger venta_linea_costo;

update public.venta_linea l
set costo = x.costo
from (
  select r.id,
         case when a.id is not null then nullif((a.datos_antes ->> 'costo')::numeric, 0)
              else nullif(p.costo, 0) end as costo
  from public.venta_linea r
  join public.producto p on p.id = r.producto_id
  left join lateral (
    select a.id, a.datos_antes
    from public.auditoria a
    where a.tabla = 'producto'
      and a.accion = 'update'
      and a.registro_id = r.producto_id
      and a.datos_despues ? 'costo'
      and a.creado_en > r.creado_en
    order by a.creado_en, a.id
    limit 1
  ) a on true
  where r.costo is null
) x
where x.id = l.id
  and x.costo is not null;

alter table public.venta_linea enable trigger venta_linea_protegida;
alter table public.venta_linea enable trigger venta_linea_actualizado_en;
alter table public.venta_linea enable trigger venta_linea_totales;
alter table public.venta_linea enable trigger venta_linea_costo;

-- ─── 3. Los reportes de margen ───
-- Se reescribe la definición vigente cambiando sólo de dónde sale el costo
-- (p.costo → l.costo). Si el texto no está como se espera, la migración falla
-- entera y no queda nada a medias.

do $$
declare
  f text;
  def text;
  nueva text;
begin
  foreach f in array array['public.reporte_ventas(date,date)', 'public.reporte_equipo_vendedores(date,date)'] loop
    def := pg_get_functiondef(f::regprocedure);
    nueva := replace(def, 'nullif(p.costo, 0) as costo', 'nullif(l.costo, 0) as costo');
    nueva := replace(nueva, 'r.raiz_nombre, p.costo', 'r.raiz_nombre, l.costo');
    nueva := replace(nueva, 't.canal, t.facturado, p.costo', 't.canal, t.facturado, l.costo');
    if nueva = def or nueva ~ 'p\.costo' then
      raise exception 'No se pudo cambiar el costo en %: la definición no es la esperada.', f;
    end if;
    execute nueva;
  end loop;
end;
$$;
