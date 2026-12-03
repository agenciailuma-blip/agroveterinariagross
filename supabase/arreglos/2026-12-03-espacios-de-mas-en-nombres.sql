-- ─────────────────────────────────────────────────────────────
-- Espacios de más en el nombre de los productos (Lucas, 03/12)
--
-- «PEDIGREE  SOBRE CACHORRO» (dos espacios) se ve igual que los demás
-- pero se ordenaba distinto. Se dejan con un solo espacio entre
-- palabras y sin espacios en las puntas. Sólo nombre_interno de los
-- productos no dados de baja; el nombre de la tienda no se toca.
--
-- Frenos:
--   · Se corta si no es la base del local (no está el producto 212
--     PEDIGREE de Gross).
--   · Correrlo de nuevo no cambia nada: sólo toca los que todavía
--     tienen espacios de más.
-- Cada fila cambiada queda en el registro de auditoría y, por
-- actualizado_en, baja sola a las PC del mostrador.
-- ─────────────────────────────────────────────────────────────

begin;

do $$
begin
  if not exists (select 1 from public.producto where codigo = '212' and nombre_interno ilike 'pedigree%') then
    raise exception 'No es la base de Gross: no se cambia nada';
  end if;
end $$;

update public.producto
set nombre_interno = btrim(regexp_replace(nombre_interno, '\s+', ' ', 'g'))
where eliminado_en is null
  and nombre_interno is distinct from btrim(regexp_replace(nombre_interno, '\s+', ' ', 'g'));

commit;
