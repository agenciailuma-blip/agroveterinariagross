---
tags: [spec, promos, pantallas, base]
fecha: 2026-12-03
estado: aprobada 03/12 («Dale, las seis»); migración sin aplicar
---

# Promos · Trivia con cartas

Pedido del usuario del 03/12: una sección **Promos** en el sistema donde se irán sumando sorteos y
otros juegos. La primera es la **Trivia**: un enlace público para participar (se usa primero en un
evento, en una tablet o en el celular de cada uno) y una pantalla en el sistema para armarla y ver
quién participó. Siempre se gana: es una excusa para charlar con la gente.

## El recorrido del participante (enlace público)

Una pantalla por paso, pensada para celular, con la marca de Gross. Títulos en **Luckiest Guy**,
textos en **Ubuntu**. Arriba, una barrita de avance.

1. **Portada:** título y texto configurables, botón «¡Empezar!».
2. **Datos 1:** nombre, localidad y WhatsApp.
3. **Datos 2:** ¿Perro, gato u otro? (tres botones grandes con dibujo).
4. **Datos 3:** ¿Cachorro, adulto o senior?
5. **Preguntas** (cantidad configurable). Cada una es de uno de dos tipos:
   - **Sí o no.**
   - **Una de varias opciones redactadas** (a, b, c…), por ejemplo «¿Qué porcentaje de sus envases
     se puede reciclar? a) 50 % · b) 75 % · c) 100 %».
   
   Al tocar una respuesta aparece su explicación (cada pregunta tiene una para el acierto y otra
   para el error). **Acierto:** verde, tilde, un saltito y papelitos chicos, «¡Bien!». **Error:**
   naranja suave (no rojo), cruz, un leve sacudón, «¡Casi!», y se marca cuál era la correcta. En
   los dos casos sigue «Siguiente». Equivocarse no saca del juego.
6. **Las cartas** (estilo Brubank, sin cartas negativas ni la dorada): un mazo de cartas boca
   abajo con el revés ilustrado (perros, gatos y otros animales felices jugando, comiendo,
   durmiendo; varios diseños que se alternan). Botón redondo «Girar»: las cartas pasan y se
   barajan, una queda al frente, se da vuelta y muestra **la cara** (la imagen que suben ustedes)
   con el premio escrito. Papelitos.
7. **Premio:** «¡Ganaste una muestra gratis!», un **código corto** (ej. `GROSS-4K7Q`) y el texto
   configurable de cómo retirarlo («Mostrá esta pantalla en el stand»).

Como alternativa a las cartas, cada trivia puede elegir **raspadita**: una tarjeta que se raspa con
el dedo y descubre la misma imagen y premio.

## La configuración (en el sistema)

Menú nuevo **Promos › Trivias**. Lista de trivias (ordenable por columna, de a 50) con nombre,
estado (borrador / activa / cerrada), participantes y premios entregados. Botón **Nueva trivia**.

Al editar una trivia:

- **Portada:** título y texto.
- **Preguntas:** agregar, ordenar y borrar. Por cada una: tipo (sí o no / varias opciones), el
  texto, las opciones (si es de varias), cuál es la correcta, explicación del acierto y del error.
- **Final:** cartas o raspadita; **imagen de la cara** (JPG o PNG que se sube, se recorta al
  formato de carta); premio («Muestra gratis») y texto de cómo retirarlo.
- **Enlace:** botón para copiarlo y un **código QR** para imprimir en el stand. Activar / cerrar.
- **Participantes:** tabla con fecha, nombre, localidad, WhatsApp (con botón que abre el chat),
  mascota, edad, aciertos, código del premio y si ya se entregó (botón «Entregado»). Exportar a
  Excel.

Una vista previa muestra la trivia como la ve el participante, sin guardar nada.

## Por dentro

- **Base:** tablas `promo_trivia` (las preguntas van adentro, en una lista) y
  `promo_participacion`, con permisos: sólo quien tenga `promos.administrar` las ve y las edita.
- **El enlace público no lee ni escribe tablas directo.** Usa dos funciones de la base:
  una que entrega la trivia activa, otra que guarda la participación y devuelve el código del
  premio, y una tercera que devuelve el premio de antes a quien repite (WhatsApp y nombre tienen
  que coincidir). La correcta viaja con la trivia, a propósito: siempre se gana, así que no hay
  nada que esconder, y los aciertos se recalculan en la base. Frenos contra el abuso: una vez por
  WhatsApp (10 cifras justas, o con + si es de otro país), tope por origen y por minuto, código de
  6 caracteres al azar y validación de largo de cada campo. En el stand se compara nombre y
  WhatsApp antes de marcar entregado.
- **Imagen de la cara:** se guarda en un espacio público de archivos de la base (sólo imágenes,
  hasta 2 MB).
- **Dónde vive el enlace:** en la misma web del sistema, en una dirección pública que no pide
  sesión (ej. `…/promo/evento-diciembre`). Sale con la próxima versión que se publique.
- La tipografía Luckiest Guy pasa a `app/public/fuentes/` (sólo la usa la promo).
- Las ilustraciones del revés se dibujan en SVG dentro del sistema (livianas, se ven nítidas en
  cualquier pantalla).

## Después de la primera prueba (03/12)

- Pantalla nueva después de la edad: «¿Qué alimento le das?», texto libre de una línea, obligatorio.
- El premio es optativo (puede ir escrito en la imagen de la cara).

## Decisiones (aprobadas las seis el 03/12)

1. **Una participación por WhatsApp en cada trivia.** Si alguien repite, ve su premio de antes en
   vez de jugar de nuevo. *Recomendado.*
2. **Aviso de datos personales** *(cambiado el 03/12: la casilla es optativa; sin tildar juega igual y queda marcado «No quiere contacto»)*: una casilla obligatoria en Datos 1 («Acepto que Agroveterinaria
   Gross me contacte por WhatsApp») con un enlace a un texto corto de privacidad. *Recomendado: lo
   pide la ley de datos personales y sirve para usar la lista después.*
3. **Entrega del premio:** código en pantalla + botón «Entregado» en el sistema, sin tocar el
   stock. *Recomendado: la muestra gratis hoy no está como producto.*
4. **Premios:** uno solo por trivia ahora («Muestra gratis»), dejando lugar para que más adelante
   haya varios con distinta chance. *Recomendado.*
5. **Final:** cartas y raspadita, a elegir por trivia. *Recomendado; si se quiere achicar, primero
   sólo cartas.*
6. **Permiso «Promos»:** lo tiene el Administrador; se le puede dar a otros roles desde *Roles*.

## Pruebas

- Pruebas automáticas del armado de preguntas, del recorrido y del control de duplicados.
- Prueba SQL de las funciones públicas (`supabase/pruebas/promos-trivia.sql`), que deshace todo.
- La pantalla pública y la de configuración se miran funcionando en la computadora y a 375 px, con
  una trivia de prueba en la vista local (sin tocar la base).
