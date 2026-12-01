# 82 · La rueda y el centro de giro: ACC frente a ALEPHIA View (medido)

1-dic-2026 · análisis y luego opción A hecha EN LOCAL, sin commit (§5) · pedido del propietario: «en ACC, cuando te acercas a un elemento, es como
si se teletransportara cerca y llegas a girar o navegar cerca de ahí; en Tandem y en el nuestro, al girar respecto a
una tubería, en algún momento me tapa la columna».

## 1 · Cómo se midió

El mismo hospital en los dos visores, con la sesión del propietario:
- ACC: `100017-CNSG001-131-ZZ-MD-BM-100001.nwd` (modelo federado, V27), proyecto 100017-E.S. SECHURA.
- ALEPHIA: CENTRO_SALUD, 4 modelos, en el banco (5181, el mismo código de cámara que producción).

En cada vuelta de rueda real, con el cursor quieto sobre un punto, se anotó la distancia de la cámara a la superficie
bajo el cursor y la distancia del centro de giro a esa superficie. ACC ignora la rueda simulada desde la página
(ya visto el 17-sep): las vueltas son del navegador. Los dos visores son el mismo motor (LMV 7).

## 2 · Lo medido

**Preferencias de navegación** (leídas del visor de cada uno):

| Preferencia | ACC | ALEPHIA |
|---|---|---|
| `wheelSetsPivot` (la rueda pone el centro de giro bajo el cursor) | **true** | **false** |
| `zoomTowardsPivot` | false | false |
| `fusionOrbit` / `fusionOrbitConstrained` | true / true | true / true |
| `orbitPastWorldPoles` | true | true |
| `alwaysUsePivot`, `selectionSetsPivot`, `clickToSetCOI` | false | false |
| Rueda hacia adelante | acerca | acerca |

**Cada vuelta de rueda:**

| | ACC | ALEPHIA |
|---|---|---|
| Avance hacia el punto del cursor | ~7 % de la distancia a esa superficie (355 → 329 → 305 → 283 ft) | igual, ~7 % (292,6 → 271,7 → 252,3 → 234,3 ft) |
| Centro de giro tras la vuelta | **en el punto del cursor** (0,0–0,1 ft de la superficie) | **no se mueve** (se queda a 32,2 ft, en otro sitio) |

Acercándose hasta el final en ACC (4417 → 2986 → 1742 → 886 → 455 → 235 → 121 → 59 → 29 → 14 → 7 → 4,3 → 3,4 →
2,7 ft): lejos avanza mucho, cerca frena, y se para delante de la superficie sin atravesarla.

## 3 · Qué explica lo que nota el propietario

El acercamiento es el mismo en los dos. La diferencia está en **dónde queda el centro de giro**:
- En ACC, al acercarte con la rueda a la tubería, el centro de giro ya está EN la tubería. Al girar después (pinches
  donde pinches), giras pegado a ella, en un círculo pequeño: eso se siente como «estar ahí».
- En ALEPHIA el centro de giro se fija al PRESIONAR el botón (`utils/pivotUnderPointer.js`, hecho para tablet y
  escritorio): si presionas sobre la tubería, gira en ella; pero si presionas sobre la columna, el piso o el cielo
  (lo habitual al «agarrar» para girar), gira alrededor de la columna, del piso o del último centro, lejos, y en el
  círculo grande la columna se cruza delante.

## 4 · Propuesta (pendiente del propietario)

A. **Como ACC** (recomendada): `wheelSetsPivot = true`, y presionar para girar deja de mover el centro de giro con el
   ratón (en tablet se queda como está: allí no hay rueda). Un cambio de preferencias, sin tocar el motor.
B. **Las dos cosas**: la rueda pone el centro y presionar sobre geometría también lo cambia. Más libre, pero el clic
   para girar puede «robar» el centro que dejó la rueda.

Medir después con el mismo gesto: acercarse a una tubería tras una columna y girar.

## 5 · Opción A, hecha (1-dic, en local, sin commit)

`utils/pivotUnderPointer.js`: opción `ruedaPoneElCentro`. Con ratón enciende `wheelSetsPivot` (y la vuelve a encender
cuando el perfil de LMV la reescribe al cargar un modelo) y deja de poner el centro al presionar; en táctil, igual que
antes. Solo el visor principal la usa (`Viewer.jsx`); los visores 4D siguen como estaban.
Prueba `src/utils/__tests__/pivotUnderPointer.test.mjs` 2/2.

Medido en el banco con el hospital, rueda real:

| | Antes | Ahora |
|---|---|---|
| Centro de giro tras una vuelta de rueda | a 28–32 ft del punto del cursor | **0 ft** (en el punto), como ACC |
| Avance por vuelta | ~7 % | ~7 % (302,8 → 281,7 → 262,1 ft) |
| Girar agarrando en el vacío o en otro edificio | el centro se iba ahí | **el centro no se mueve** (0 ft) |
| Clic para seleccionar | selecciona | selecciona (sin cambio) |

## 6 · La causa de fondo: la cámara ORTOGRÁFICA de los NWC (1-dic, en local, sin commit)

El propietario probó la opción A y «sigue igual». Medido con su gesto: la rueda casi no avanzaba (0,14 ft por vuelta a
65 ft de la superficie) y al girar la cámara mantenía 69,6 ft hasta el centro. La causa: **los 4 NWC traen guardada una
cámara ortográfica** (`getDefaultCamera().isPerspective = false` en PL, ST, ME y AR) y el visor la respetaba
(«Proyección: predeterminada»). En ortográfica no hay distancia: la rueda amplía la imagen, la cámara se queda lejos y
gira en un círculo grande. ACC abre el mismo hospital en perspectiva, 45°. Las preferencias de navegación de los dos
visores ya eran idénticas (comparadas todas); solo cambiaba esto.

`utils/perspectivaComoACC.js` (+ prueba 8/8 con pivotUnderPointer): «Predeterminada» pasa a «Perspectiva» y, cuando la
cámara se queda quieta en ortográfica sin que el usuario la haya elegido, vuelve a perspectiva 45° conservando el
encuadre. Hace falta lo segundo porque el botón de inicio restaura la cámara del modelo tal cual, aunque la preferencia
diga perspectiva (medido). Si el usuario elige «Ortográfica» en Configuración, se respeta.

Medido en el banco: al abrir, perspectiva 45° desde el primer modelo; tras el botón de inicio, perspectiva 45°; rueda
357,7 → 284,7 ft en 3 vueltas (~7 %, como ACC) con el centro de giro en la superficie apuntada.

Ojo: una vista guardada capturada en ortográfica se restaura y pasa a perspectiva (encuadre conservado). Bancos de
vistas guardadas sin cambio: capturarVistaV2 63/63, restaurarVistaV2 150/150, savedViewV2 117/117.
