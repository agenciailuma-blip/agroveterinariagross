# El costo de un producto

Ve costos quien tiene «Ver reportes» o «Ver compras» (`app.puede_ver_costos()`, 22/12). Spec:
[`specs/2026-12-22 Quién puede ver los costos.md`](../specs/2026-12-22%20Quién%20puede%20ver%20los%20costos.md).

### En la app, el costo se lee de `vista_stock`, nunca de `producto`
`vista_stock` lo entrega vacío a quien no puede verlo. Un `select('*')` o un `costo` pedido a
`producto` lo deja a la vista, y va a fallar cuando se cierre esa lectura (paso 3 de la spec).

### Vacío no quiere decir «sin costo»
Puede ser que quien consulta no lo vea. Por eso la ficha no pone los campos en el formulario
(`conSusCostos`): si los pusiera vacíos, guardar borraría el costo.

### Una tarea del servidor que lea `vista_stock` recibe el costo vacío
Sin un usuario con sesión no hay permiso que mirar. Hoy ninguna lo hace; si hace falta, que lo lea de
`producto`.

### El costo de cada venta está en `venta_linea_costo`
No es una columna de `venta_linea` porque `editar_venta_en_caja` lee el renglón entero con los
permisos del cajero. Lo completa la base; las PC no lo mandan.
