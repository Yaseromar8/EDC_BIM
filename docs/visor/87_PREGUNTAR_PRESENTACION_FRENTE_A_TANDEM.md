# 87 · Preguntar: presentación frente al asistente de Tandem

8-dic-2026. Mirado en el Chrome del dueño (cuenta JP), facility «HOSPITAL» de Tandem. **Solo presentación**: no se compara cómo calcula, y el asistente de Tandem es IA, que nosotros no usamos. No hay nada implementado.

## 1 · Lo observado en Tandem

Hice dos preguntas, solo de lectura:

| Pregunta | Respuesta | Tiempo |
|---|---|---|
| «¿Cuántas columnas hay en el Nivel 1?» | **279 columnas** | ~40 s |
| «Volumen de las columnas por nivel» | tabla de 8 niveles | ~70 s |

**Panel**

- Lateral derecho, oscuro, de unos 290 px de ancho.
- Cabecera con un icono y el nombre «Autodesk Assistant», más una × para cerrar.
- Debajo, tres pestañas solo con icono: conversación, historial y biblioteca. A la derecha hay un «+» para empezar una conversación nueva.
- Al abrir aparecen una frase de presentación y cuatro sugerencias. Cada sugerencia es una tarjeta con una flecha «↪» y texto en negrita.
- La caja de pregunta está abajo, con varias líneas, un borde azul al enfocarla y un botón de enviar con icono.
- Debajo de la caja hay un aviso fijo: «Las respuestas generadas por IA pueden ser incompletas o inexactas».

**Turno**

- La pregunta del usuario va en una tarjeta gris con borde redondeado. La respuesta va debajo, en texto corrido, sin tarjeta.
- Mientras trabaja enseña los pasos en gris («Buscando la categoría…», «Obteniendo el volumen… segunda página»). Cada paso se queda como una línea plegable, por ejemplo «› Pensado para 22 segundos».
- **La cifra va en negrita dentro de una frase**: «Hay **279 columnas** en el Nivel 1…».
- Los nombres técnicos van en letra de máquina dentro de una pastilla:
  - el archivo, `100005-CSRC001-…-000001.rvt`, recortado por el principio si es largo («…ST-000001.rvt»);
  - la propiedad, `Cotas.Volumen`.
- Lo que queda fuera de la cifra va en un párrafo aparte: «Hay además 3 columnas sin nivel asignado, que no están incluidas en esa cifra».
- Hay un bloque **«Cómo se calculó:»** en negrita, seguido de **«Resultados:»** con viñetas que destacan lo principal («El Piso Técnico concentra el mayor volumen…»).

**Tabla**

- Va en una tarjeta propia con cuatro iconos arriba: buscar, copiar, descargar y pantalla completa.
- La cabecera tiene fondo.
- Pagina las filas («1-8 of 8», con flechas ‹ ›).
- Tiene desplazamiento horizontal si hay más columnas.
- Abajo hay un «+ Mostrar más».
- Las cifras van alineadas a la derecha.

**Lo que NO hace:** no toca el modelo. No aísla ni colorea, y no hay ningún botón para llevar la respuesta al visor.

## 2 · Cómo está hoy Preguntar (`PreguntarPanel.jsx`)

- Panel claro de 360 px, con cabecera «PREGUNTAR» y los enlaces «Limpiar» y ×.
- La pregunta va en negrita, sin tarjeta.
- Debajo, «Entendí: …» en gris.
- La cifra es la frase entera en negrita de 14 px.
- Tabla simple a 12 px, con las cifras alineadas a la izquierda.
- Acciones: Aislar, Ver en la Planilla, Copiar tabla y los ms.
- La caja es de una sola línea, con el botón «Preguntar».

**Lo que ya tenemos y Tandem no:**

- respuesta en 0,1–0,8 s (en frío, 4–13 s), frente a 40–70 s;
- Aislar y Ver en la Planilla;
- clic en una fila de la tabla para aislar esos elementos;
- dudas con botones, en vez de suponer.

## 3 · Qué mejoraría, solo de presentación

Por orden de lo que más se nota. Nada cambia lo que se calcula.

1. **Destacar solo la cifra, no la frase.** Hoy va en negrita la frase entera: «Hay 279 columnas en el Nivel 1». Mejor «Hay **279 columnas** en el Nivel 1», en texto normal salvo la cifra y la unidad. Se lee de un vistazo.
2. **Pregunta en tarjeta.** La pregunta iría en una tarjeta gris clara con borde redondeado, como Tandem, y la respuesta debajo en texto corrido. Así se separan mejor los turnos cuando hay varios.
3. **Nombres técnicos en pastilla de letra de máquina.** La columna usada (`Cotas::Tamaño`), el archivo (`…ST-000001`) y los valores igualados («Ø4"»). Hoy se mezclan con la frase. Los nombres largos se recortarían por el principio, porque el final es lo que distingue.
4. **«Lo que no entra» en un párrafo aparte, en gris.** Por ejemplo: variantes de nivel incluidas, elementos sin nivel o sin valor. Hoy va en la misma línea que la cifra o en el «Entendí».
5. **«Cómo lo calculé», plegable.** «Entendí: …» y la nota de la columna irían dentro de una línea «› Cómo lo calculé», cerrada por defecto, como el «Pensado para…» de Tandem. La respuesta queda corta y el detalle sigue a un clic.
6. **Tabla:**
   - cabecera con fondo;
   - cifras alineadas a la derecha con la unidad en la cabecera;
   - una fila de **total** al final;
   - Copiar dentro de la propia tabla, como icono arriba a la derecha.

   Sin paginar: con pocas filas no hace falta, y ya mostramos «Se muestran N de M».
7. **Mientras calcula,** el avance («Leyendo Cotas::Tamaño: 3 de 12 modelos…») en gris con un punto que late. Al terminar, se pliega dentro de «Cómo lo calculé» con el tiempo («en 4,6 s»). Así sustituye a los «ms» sueltos a la derecha.
8. **Sugerencias iniciales en tarjeta** con la flecha «↪», en vez de botones planos.
9. **Caja de varias líneas** (Intro envía y Mayús+Intro cambia de línea), con el botón de enviar como icono dentro de la caja.
10. **Cabecera:** «Nueva conversación» como un «+», en lugar del enlace «Limpiar».

**Lo que NO copiaría:**

- el panel oscuro, porque el visor es claro (paleta D-24);
- el aviso de IA, porque Preguntar no usa IA;
- las tres pestañas de historial y biblioteca, porque no tenemos ese contenido;
- la paginación de la tabla;
- el icono de destellos, porque parece IA.

## 4 · Alcance si se aprueba

- Solo `frontend-react/src/components/PreguntarPanel.jsx`: el JSX del turno y el CSS que lleva dentro.
- `responder.js` ya devuelve el texto. Para los puntos 1, 3 y 4 haría falta que devuelva la cifra, los nombres y la nota **por separado**, en vez de una sola frase. Es un cambio de forma, no de cálculo.
- Pruebas: los bancos de Preguntar no deben cambiar sus cifras, y se mira en el banco 5181 con el hospital.

## 5 · Las otras dos pestañas de Tandem (vistas el 8-dic)

- **Historial de chat (reloj).** Lista de conversaciones anteriores con buscador «por nombre de chat o tema», la hora («39min», «8h») y un menú ⋮ por conversación. Ahí están las pruebas del dueño de hace 8–9 h con nuestras mismas frases.
- **Biblioteca de indicaciones (libros).** **No es un sitio para subir documentos.** Guarda preguntas («indicaciones») para repetirlas: se guarda una con el marcador que aparece al pasar el ratón por la pregunta. Vacía: «No se ha guardado ninguna indicación».
- **Al pasar el ratón por una pregunta:** copiar, editar y guardar (marcador). **Por una respuesta:** copiar, valorar (pulgares) y reportar.
- **«Mostrar más» en una tabla** la abre en grande como segunda columna a la izquierda del chat, con buscar, copiar, descargar y cerrar. Al hacer clic en una fila queda seleccionada («1 row selected»).

Para nosotros, sin IA:

- **Biblioteca = «preguntas guardadas» del frente.** Encaja con los sinónimos del frente que ya se guardan en este navegador. Compartirlas con el equipo necesitaría servidor y migración, así que es decisión tuya.
- **Historial:** hoy se pierde al cerrar el panel. Guardarlo en este navegador sería solo visor.

## 6 · Aplicado (8-dic)

Puntos 1 a 10 de §3:

- cifra en negrita y notas en gris aparte;
- pastillas para columnas, niveles y valores;
- pregunta en tarjeta;
- «Cómo lo calculé» plegable, con el tiempo;
- tabla con cabecera, cifras a la derecha, fila de **Total** e icono de copiar (que copia también el total);
- punto que late mientras calcula;
- sugerencias en tarjeta con «↪»;
- caja de varias líneas (Intro envía, Mayús+Intro cambia de línea) con botón de enviar;
- «+» para una conversación nueva.

Cambios en el código:

- `responder.js` devuelve `cabeza` y `notas` por separado (con `texto` = las dos juntas, como antes) y `tabla.total`;
- la columna de la nota de medida ahora va entre «», para que salga como pastilla.

Pruebas:

- frases 45/45 y combinaciones 6.012/6.012;
- lint limpio;
- build del banco correcto;
- visto con CS_SECHURA en el Chrome del dueño: [evidencias/87_preguntar_presentacion_hospital.png](evidencias/87_preguntar_presentacion_hospital.png).

**Defecto anterior a este cambio, encontrado al probar.** Si se pregunta antes de que el frente termine de cargar, contesta «En este frente no hay "columnas"». Debería decir que todavía está cargando. Sin arreglar.

## 7 · Icono y pestaña Referencias (8-dic)

**Icono.** El dueño descartó los iconos genéricos (globos, cubos, lupas) por no guardar relación con la marca, y también el rayado y el garabato por desordenados. Quedó **la «A» de ALEPHIA dibujada de un solo trazo**, minimalista: `src/components/LogoTrazo.jsx`.

- Usa la geometría limpia de la «A» (curvas, no el calco dentado de `public/brand/`), con sus cortes.
- Un solo recorrido sin levantar el lapicero; donde hace falta, repasa una línea ya dibujada, así que no aparece ningún enlace que no esté en el logo.
- Ciclo: dibujar 2,4 s, quieta 1,8 s, borrar por el mismo camino 1,2 s, pausa 0,4 s.
- En la barra (`IconoPreguntar`, que importa `TopBar.jsx`) está quieta y el ciclo solo corre con el ratón encima del botón. En la cabecera del panel, igual con el título.
- Mientras calcula, en bucle y en azul, en lugar del punto que latía.
- Con «reducir movimiento» queda quieta. Sin dependencias: SVG y `requestAnimationFrame`.

Riesgo asumido: en la barra hay dos «A», la del logo de la izquierda y la del botón. El dueño lo prefirió a un icono sin relación con la marca.

**Pestaña Referencias.** Junto a «Conversación». Por ahora solo explica lo que vendrá (itemizado, lista de interés, requisitos de información, preguntas guardadas; ver [88](88_PREGUNTAR_REFERENCIAS_DEL_FRENTE.md)). Sin funcionalidad: el dueño lo deja para después.
