---
actualizado: 2026-12-15
estado: programado (0.33.0); falta aplicar la migración y publicar
tamaño: grande
---

# Pantalla de categorías

## Por qué

Audio de Lucas (15/12): no puede crear subcategorías («Alimentos» → «Alimento seco», «Alimento
húmedo»), algunas categorías no se dejan crear y la nueva no le aparecía en la barra de la tienda.

Lo que se encontró:

- La base ya admite subcategorías (`categoria.padre_id`) y la API de la tienda ya manda `padre` en
  `/clasificaciones`. Falta la pantalla: hoy una categoría sólo se crea con el «+» de la ficha del
  producto, que pide el nombre y nada más.
- La barra de la tienda no se arma sola: es un menú que se carga a mano en el administrador de la
  tienda. «Varios» llegó a la tienda el 09/12 y se sumó a la barra a mano el 11/12. Eso es de la
  tienda, no de esta pantalla.
- El «+» falla sin explicar bien por qué: nombre repetido (también con otras mayúsculas o
  acentos), sin permiso o sin conexión.

## Qué se hace

**Productos → Categorías** (una pestaña, como Stock → Avisos).

- Lista en árbol: cada categoría con sus subcategorías debajo y cuántos productos tiene cada una.
  Ordenable por nombre, orden y cantidad de productos.
- **Nueva categoría**: nombre y, opcional, «Va dentro de» (una categoría principal).
- **Editar**: cambiar el nombre, la categoría madre y el orden. El `slug` no cambia al renombrar,
  así la tienda no pierde los enlaces.
- **Quitar**: sólo si no tiene productos ni subcategorías; si tiene, la pantalla dice cuántos y
  ofrece pasarlos a otra antes.
- Mensajes claros al crear: «Ya existe "Alimento seco"» (con el botón para usarla), «Hace falta
  internet para crear una categoría», «Tu usuario no puede editar productos».

En la ficha del producto, el desplegable muestra «Alimentos › Alimento seco», y el «+» permite
elegir la madre.

## Lo que no cambia

- La pantalla en sí no necesita migración (`padre_id`, las reglas de permiso y la API ya están).
  La decisión 2 sí: el filtro por categoría de los reportes, «Vender online toda la categoría» y
  los avisos de stock viven en funciones de la base, y hay que enseñarles a incluir las hijas.
- La base local de las PC: crear y editar categorías pide conexión, como hoy.
- La API de la tienda: ya manda la madre de cada categoría.

## Decisiones (para el usuario)

1. **Dos niveles** (categoría y subcategoría), no más. Alcanza para lo que pide Lucas y evita
   árboles que nadie mantiene.
2. **Filtrar por «Alimentos» incluye sus subcategorías** en Productos, Reportes, «Vender online
   toda la categoría» y los avisos de stock por categoría. Es lo que Lucas espera al ver el árbol.
3. **Quién puede:** el mismo permiso de hoy (editar productos).

## Para la tienda

- Que la barra sume sola las categorías nuevas, o que avise cuando llega una.
- Cómo muestran las subcategorías (dentro del menú de la madre, en la página de la categoría).
