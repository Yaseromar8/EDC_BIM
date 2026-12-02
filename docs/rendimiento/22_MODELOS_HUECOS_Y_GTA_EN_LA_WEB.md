# 22 · Modelos «huecos» (ACC, Revizto) y cómo GTA V corre en el navegador

2-dic-2026. Solo investigación: **no se cambió nada del visor**.

Pedido del dueño: «investiga sobre los modelos huecos, Revizto lo hace también» y
«cómo es que lograron que GTA V corra en la web».

---

## 1 · Los modelos «huecos»

### 1.1 Qué dice la documentación (y qué no)

Busqué en la ayuda de Autodesk, las notas de versión del visor (LMV), la ayuda de
Revizto y foros. **Ninguna fuente describe un «modo de modelos grandes» que deje los
elementos huecos.** Lo que sí existe:

| Dónde | Qué hace | Fuente |
|---|---|---|
| Visor de Autodesk, **WebGPU** activado | Los objetos **fantasma** (ocultos o no aislados) se dibujan **solo con sus aristas**, sin superficie semitransparente. | Ayuda del visor, tabla WebGPU, «Ghost hidden objects». |
| Visor de Autodesk **v8** (versión previa, oct-2026) | El fantasma por defecto pasa a ser «tramado» (*dithered*); «Large model experience» deja de ser opción: siempre activo. | Changelog 7.130.0 / 7.131.0. |
| App móvil de ACC, hoy **Autodesk Forma** | Visor nativo nuevo que **carga solo la parte visible** de un modelo grande, más *occlusion culling* (no dibuja lo que queda tapado). Mientras carga, lo no visible aún no está. | Notas de versión de sep. y may. de Forma. |
| Revizto | Ajuste de **calidad gráfica**; recomienda apagar las **sombras en tiempo real** («muy exigentes») y usar **cajas de sección** para modelos grandes. Hubo modos **Rayos X / transparente** (Revizto 1.2); no encontré si siguen. | Guía de usuario de Revizto; Architect Magazine. |

### 1.2 Qué es, lo más probable, lo que viste

No lo puedo afirmar sin verlo. Por orden de probabilidad:

1. **WebGPU activado en ACC.** Con WebGPU, todo lo que no está aislado se ve solo con
   aristas, es decir hueco. En los ajustes de ACC, WebGPU aparece junto a «Large model
   experience», y es fácil tomarlo por el «modo de modelos grandes».
2. **La app móvil o tablet de Forma**, que carga solo lo que miras.
3. **Un estilo visual tipo Rayos X** (como en Revit o Rhino): las superficies
   transparentes y las aristas marcadas.

### 1.3 Lo importante para nosotros

- **«Hueco» es un aspecto visual, no lo que da velocidad.** La velocidad sale de
  dibujar menos: menos píxeles, menos objetos o solo lo visible. Dibujar solo aristas no
  sale gratis: cada arista también se dibuja. Por eso Autodesk lo usa para los
  **fantasmas**, no para el modelo entero.
- **Ya tenemos WebGPU disponible.** El visor carga `viewers/7.*`
  (`frontend-react/index.html:39`), que hoy resuelve a la **7.133.1** (29-nov-2026).
  Desde la 7.123 (jul-2026), WebGPU está disponible para todos y se activa en los
  ajustes. No funciona en Firefox ni Safari.
- **La v8 es una versión previa.** No conviene pasarse aún. Cuando salga estable, habrá
  que tener en cuenta lo siguiente:
  - exige **WebSockets**;
  - guarda la geometría **solo en OPFS**, el almacén de archivos del navegador;
  - carga los datos desde `vds.*.autodesk.com`, así que puede hacer falta permitir ese
    dominio;
  - borra varias API antiguas;
  - las extensiones tienen que estar escritas como clases ES6.
- **Tu regla se mantiene: aristas y sombra ambiental se quedan.** Un modo «Rayos X»
  opcional podría servir para *ver a través* (instalaciones dentro de muros), pero sería
  una herramienta de lectura, no de velocidad.

### 1.4 Siguiente paso propuesto (sin código hasta tu visto bueno)

1. **Medir WebGPU contra WebGL** con Sechura (26 RVT), en tu Chrome:
   - fotogramas por segundo al girar;
   - tiempo hasta ver el modelo;
   - memoria, cada modo en una pestaña nueva.

   El visor ya lo trae, así que esta prueba no cambia nada del producto.
2. **Una captura del modo que viste en ACC**, o decir si lo activaste en *Ajustes →
   Rendimiento → WebGPU*. Con eso cerramos el punto 1.2.

### 1.5 · Medido: WebGPU contra WebGL (2-dic-2026, Chrome del dueño, producción, CS_SECHURA, 26 RVT)

Equipo: NVIDIA (Ampere), 12 núcleos, 32 GB, pantalla de 144 Hz. Visor de Autodesk 7.133.

**Cómo se encendió, solo en su Chrome:**
- WebGPU es un ajuste «compartido» del visor. Se guarda en `localStorage['___Shared'] = {"webgpu":true}`; las claves
  `SavedSettings.*` y `Preferences.*` **no sirven** para esto.
- Al terminar se dejó **todo como estaba**: se borró `___Shared` y se restauraron las tres claves originales.
- Se comprobó al recargar: `impl._useWebGPU = false`.

**Giro de 360° en 8 s**, con la cámara movida en cada fotograma y los 26 modelos con sección:

| | WebGL (hoy) | WebGPU |
|---|---|---|
| Imágenes por segundo al girar (3 vueltas) | 106 · 100 · 98 | **141 · 142 · 142** (el tope de la pantalla) |
| Fotograma típico / el 5 % peor | 7 ms / 21 ms | 7 ms / **7 ms** |
| Fotograma más lento | 28 · 90 · 70 ms | **14 ms** |
| Tirones de más de 50 ms | 0 · 6 · 3 | **0** |
| Hasta verse nítido al parar | 183 · 160 · 164 ms | 161 · 154 · 135 ms |

**Carga** (recarga en la misma pestaña, con caché):

| | WebGL | WebGPU |
|---|---|---|
| Los 26 modelos añadidos | 11,6 s · 11,2 s | 10,7 s |
| Primera imagen nítida con los 26 | 16,6 s · 14,7 s | **12,2 s** |

**Aspecto:** igual en las dos. Las capturas con la misma cámara muestran aristas, sombra ambiental, colores y sección
iguales.

**Cautelas:**
- Una sola máquina, y potente. En portátiles con gráfica integrada la ganancia puede ser otra, o WebGPU puede no
  arrancar (entonces el visor vuelve a WebGL solo).
- No funciona en Firefox ni Safari.
- **Memoria: sin medir.**
- **Sin probar con WebGPU:** colores por filtro, temas, 4D/LOB, marcas, comparador y AR.
  `App.jsx:1644` ya menciona sombreadores propios que `restoreState` borra en WebGPU, así que hay que probarlo antes de
  encenderlo para nadie.
- La primera medición de WebGL (1 fps, carga parada) **se descartó**: la ventana estaba tapada y Chrome la frenaba a
  1 imagen por segundo.

### 1.6 · El interruptor y las herramientas con WebGPU (2-dic-2026, en local, sin commit)

**El interruptor.**
- Está en `src/lib/motorGrafico.js` y se engancha en `Viewer.jsx` justo antes de `Autodesk.Viewing.Initializer`.
- Funciona por navegador y se recuerda en `localStorage['alephia_motor_grafico']`:
  - `?graficos=webgpu` lo enciende;
  - `?graficos=webgl` vuelve al de siempre.
- **Por defecto sigue WebGL para todos.**
- Con WebGPU encendido añade a las opciones del motor `renderer: 'webgpu'`. Con WebGL no toca nada, porque Autodesk avisa
  de que pedir `'webgl'` explícitamente está en desuso.
- Anota el motor que de verdad quedó en `window.__motorGrafico = {pedido, enUso}`. Si WebGPU no arranca, el motor de
  Autodesk vuelve a WebGL solo.
- Banco `pruebas/motorGrafico.prueba.mjs`: 6/6. `funcionesDelMotor` sigue en 12/12.

**Probado en el visor local.** Frente Drenaje Urbano, 4 modelos, navegador del panel con **gráfica integrada Intel
(gen-12lp)**, así que sirve también de «equipo modesto». WebGPU arrancó: `enUso: 'webgpu'`. Cada prueba se hizo con los
dos motores y se midió por píxeles sobre `getScreenShot`:

| Qué | WebGL | WebGPU |
|---|---|---|
| Colores por elemento (`setThemingColor`, que usan Filtros, temas y avance) | se pintan | se pintan |
| Aislar, sección, selección | funcionan | funcionan |
| Capa superpuesta con material normal (líneas, marcas, replanteo, holograma) | se dibuja (25 % de la imagen) | se dibuja (25 %) |
| **Capa con sombreador propio (`THREE.ShaderMaterial`)** | se dibuja (25 %) | **no se dibuja (0 %)** |

**Lo que no funciona con WebGPU.** Usan `ShaderMaterial` y por tanto, por el mismo mecanismo, no se dibujarían:
- **El color de avance del 4D/LOB:** `LOB4DExtension.js:709`, el material por estación.
- **El rayado de la zona activa del 4D/LOB:** `LOB4DExtension.js:2765`.
- **La ortofoto proyectada:** `native/orthoCanalTrial.js:357`, un ensayo local.

No se probaron en pantalla porque el frente local no tiene esos datos. `LOB4DExtension.js` está protegido y no se tocó.

**Conclusión:** WebGPU sirve hoy para **edificios y modelos sin 4D/LOB** (Sechura). En obra lineal con 4D, `?graficos=webgl`.
Para encenderlo para todos haría falta que el 4D/LOB tuviera su versión WebGPU (permiso del dueño, fichero protegido) o
que el visor vuelva solo a WebGL al abrir el 4D.

---

## 2 · GTA V en el navegador

### 2.1 Qué es

Es un proyecto **de aficionados**, no de Rockstar: **Grand-V** (GitHub, SebasKitten) y
un artículo técnico que desmonta la versión publicada en `playgta5`, del 6-oct-2026.

**Legalidad:** usa el código y los datos de Rockstar sin licencia. El propio proyecto
dice que es «con fines educativos». Puede desaparecer en cualquier momento.

### 2.2 Cómo lo hicieron

No es un emulador ni un juego en la nube: es el **motor original del juego, recompilado
para el navegador**.

- **Código:** el motor RAGE y el juego compilados a un solo `game.wasm` de **63 MB**
  (WebAssembly de 64 bits).
  - Memoria inicial de **3 GB**, ampliable hasta **16 GB**.
  - **75 hilos** del motor repartidos en *workers* (hilos de trabajo del navegador): uno
    corre el juego, otro la GPU, otro los archivos y otro el audio.
- **Gráficos:** el juego sigue «hablando» Direct3D 11 (los gráficos de Windows).
  - Un falso Direct3D **graba** cada orden en una cinta de 32 MB.
  - El hilo de la GPU la **reproduce en WebGPU**.
  - Así **no tuvieron que reescribir el dibujo**.
  - **4.919 sombreadores** (los pequeños programas que pintan cada superficie) se
    tradujeron de antemano al lenguaje de WebGPU, y 720 se preparan durante la carga
    para que no haya tirones.
- **Datos:** los **20,9 GB** del juego se quedan en el servidor.
  - El navegador pide **trozos de 4 KB** con peticiones *Range* (solo un tramo del
    archivo).
  - Los guarda en **OPFS**, un disco privado del navegador.
  - Antes de ver la ciudad bajó **743 MB (3,5 %)**.
  - Tener **muchas peticiones a la vez** es lo que da la velocidad: 128 en paralelo dan
    14,1 MB/s; 6 en paralelo, 3,4 MB/s.
- **Equipos con poca memoria** (4 GB o menos, según `navigator.deviceMemory`):
  - el motor baja solo la calidad de texturas, la densidad y el nivel de detalle;
  - la memoria de la GPU pasa de 1,16 a 0,5 GB.

**Cautela:** todas las cifras salen de **un solo artículo**, medido en un servidor
**sin tarjeta gráfica** (0,3 fotogramas por segundo). Nadie publicó fotogramas reales con
GPU. El número de sombreadores no coincide entre fuentes: 4.919 frente a «unos 6.600».

### 2.3 Qué nos sirve de eso

| Idea del port | ¿La tenemos? | Qué haríamos |
|---|---|---|
| Bajar solo lo que se ve, por trozos | **Sí, para la geometría**: el formato SVF2 de Autodesk se transmite por partes (WebSockets) y se guarda en OPFS. | Nada: lo hace Autodesk. |
| Muchas peticiones a la vez | En parte: el inventario por modelo pide las 26 piezas. | Revisar cuántas van en paralelo. |
| Archivos con versión en el nombre, caché eterna | **Sí** (paso 3: huella en el nombre, GCS inmutable). | Nada. |
| Preparar sombreadores de antemano | Lo hace el visor de Autodesk con WebGPU. | Llega solo con la medición de WebGPU. |
| **Perfil para equipos con poca memoria** | **No.** | Idea barata: si el equipo tiene ≤ 4 GB, bajar resolución o efectos solo ahí. |
| Grabar qué se pide al abrir y precargarlo la próxima vez | No. | Útil para el inventario y Filters de una obra concreta; por medir. |

**Conclusión:** lo de GTA prueba que **el navegador ya aguanta 3D muy pesado** si se usan
WebGPU y descarga por trozos. Las dos piezas grandes (WebGPU y geometría por trozos) ya
las da Autodesk en nuestro visor. Lo que nos falta es **activar y medir WebGPU**, y quizá
el **perfil para equipos débiles**.

---

## Fuentes

- Ayuda del visor de Autodesk, ajustes:
  https://help.autodesk.com/cloudhelp/ENU/ADSKVIEWER-Help/files/AutodeskViewerTools/ADSKVIEWER_Help_AutodeskViewerTools_ViewerSettings_html.html
- Changelog del visor v7/v8: https://aps.autodesk.com/en/docs/viewer/v7/change_history
- Blog APS «Smooth Navigation» (ago-2024): https://aps.autodesk.com/node/3443
- Visor móvil, preguntas frecuentes:
  https://help.autodesk.com/cloudhelp/ENU/Docs-Files/files/files-on-mobile/View_Files_Mobile_FAQ.html
- Notas de versión de sep.:
  https://www.autodesk.com/blogs/construction/september-product-releases-for-autodesk-construction-cloud/
- Notas de versión de may. (Forma):
  https://www.autodesk.com/blogs/construction/may-autodesk-forma-construction-releases-built-for-whats-next/
- Revizto, modelos de gran escala:
  https://help.revizto.com/hc/en-us/articles/4402065834511-Troubleshooting-large-scale-models
- Revizto, guía de usuario (calidad gráfica, sombras):
  https://www.scribd.com/document/782928580/Revizto-Users-Guide-R1
- Revizto 1.2, modos Rayos X / transparente: https://www.architectmagazine.com/?p=113888
- GTA V en el navegador, análisis técnico: https://ai.satyajit.si/articles/gta5-in-the-browser
- Grand-V: https://github.com/SebasKitten/Grand-V
- Nota de prensa: https://www.ubergizmo.com/2026/10/gta-v-ported-browser/
