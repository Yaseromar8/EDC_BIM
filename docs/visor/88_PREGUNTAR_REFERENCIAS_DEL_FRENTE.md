# 88 · Preguntar: «Referencias del frente», los documentos contra los que se revisa el modelo

8-dic-2026. **Solo investigación y propuesta: no hay nada implementado.**

Lo que pide el dueño:

> «La biblioteca… ¿no podría ser un lugar donde subamos documentos, Excel o algo que queramos que lea para revisar el modelo? Por ejemplo, subir un Excel de partidas y revisar el parametrizado de partida.»

## 1 · La respuesta corta

**Sí se puede, y la mitad ya existe.** Hay dos condiciones:

- **Sin IA.** El visor solo «lee» documentos con forma de tabla: Excel, CSV y, más adelante, IDS (XML). Un PDF o un Word no se puede leer y entender sin IA, así que no entra.
- **Solo se revisa lo que está parametrizado en el modelo.** Si un dato no está en ningún parámetro, se dice; no se adivina.

## 2 · Lo que ya existe (leído en el código)

| Pieza | Dónde | Qué hace hoy |
|---|---|---|
| **Itemizado de partidas por frente** (Excel) | Planilla. Servidor `routes/planilla.py`, migraciones 40 y 42 | Se sube, se guarda **con versiones** y un frente sin itemizado propio hereda el de la obra |
| **Revisión del parametrizado de partida** | `lib/planillaCobertura.js`, en «Qué falta» de la Planilla y en el Tablero | Clasifica cada elemento como «con partida del itemizado», «con sub-partida de un ítem», «con partida fuera del itemizado o sin código» o «sin partida», y aísla en 3D |
| **Criterios de medida** | Planilla, migración 41 | Qué medida nativa vale para cada unidad |
| **Listas de consulta en Excel** | Diseño en el doc 31 (25-oct), **sin hacer** | «Tu Excel es la pregunta»: cada fila se busca en el modelo y te devuelve tu tabla completada. Espera tus decisiones (doc 31 §8) |
| **Preguntar** | `lib/preguntar/` | Ya revisa «sin código de partida», «parámetro vacío», «sin nivel», «niveles mal escritos» y «duplicados» |

O sea: **«subir el Excel de partidas y revisar el parametrizado» ya se hace en la Planilla**, pero no se ve desde Preguntar, y el Excel no está a la vista como «documento de referencia».

## 3 · La propuesta: una tercera pestaña «Referencias» en Preguntar

Como la biblioteca de Tandem, pero en vez de guardar preguntas guarda **los documentos contra los que se revisa el frente**. Cada referencia tiene un **tipo**, y cada tipo trae sus preguntas.

| Tipo | Qué subes | Qué puedes preguntar | Estado |
|---|---|---|---|
| **1 · Itemizado de partidas** | El Excel de partidas, el mismo de la Planilla (se ve aquí, no se sube dos veces) | «revisa las partidas», «elementos con partida fuera del itemizado», «partidas del itemizado sin elementos», «cobertura por capítulo» | Datos y lógica ya existen; falta llevarlo a Preguntar |
| **2 · Lista de interés** | Cualquier Excel con códigos, IDs, zonas o tipos | «¿cuánto hay de cada fila de mi lista?», «aísla lo de mi lista», «lo que NO está en mi lista»; exportar tu mismo Excel completado | Diseñado (doc 31 L1) |
| **3 · Requisitos de información** | Un Excel de reglas, una por fila: **Categoría · Parámetro · Obligatorio · Valores permitidos o patrón** | «revisa el modelo contra los requisitos». Sale una tabla por regla (cumplen / no cumplen / vacíos) y un clic aísla los que fallan | Nuevo |
| **4 · Preguntas guardadas** | Nada: se guarda una pregunta con un marcador, como en Tandem | Repetirla con un clic en cada versión del modelo | Nuevo, pequeño |

### 3.1 · El tipo 3, más de cerca

Es lo que hacen los revisores profesionales, como las reglas de Solibri o las comprobaciones de BIMcollab. El **estándar oficial** es **IDS** (Information Delivery Specification) de buildingSMART, oficial desde 2024: un fichero que dice qué información debe tener cada tipo de elemento (doc 31 §2). Nuestro Excel de requisitos tendría **las mismas cuatro partes que una regla IDS**: a qué elementos aplica, qué parámetro, si es obligatorio y qué valores valen. Así, más adelante se puede **importar un IDS** que exija una entidad sin rehacer nada.

Ejemplo de Excel de requisitos para la partida:

| Categoría | Parámetro | Obligatorio | Valores permitidos / patrón |
|---|---|---|---|
| Columnas estructurales | `03_05_DSI_CodigoDePartida1` | sí | del itemizado |
| Muros | `03_05_DSI_CodigoDePartida1` | sí | del itemizado |
| Tuberías | `Diámetro` | sí | 110 mm, 160 mm, 200 mm |
| Todas | `Marca` | sí | patrón `^[A-Z]{1,3}-\d+$` |

Y la respuesta en Preguntar:

> **4 de 4 reglas revisadas · 2 no se cumplen**
> - Muros · `CodigoDePartida1` obligatorio: **1.204 sin dato** de 3.300
> - Todas · `Marca` con patrón: **13.330 vacías**, 2 cumplen

Cada fila de la tabla aísla sus elementos y «Ver en la Planilla» los lleva a la Planilla.

### 3.2 · Cómo reconoce las columnas del Excel

Igual que hoy el itemizado (doc 24) y la lista del doc 31: **por los valores, no por los encabezados**. Dice siempre en qué parámetro encontró cada columna, y pregunta si hay dos posibles. Aplica la misma regla de Preguntar v2: lo que no entiende no da cifra, se pregunta.

## 4 · Qué no haría

- **Leer PDFs, Word o planos para «entender» requisitos.** Eso es IA, y aquí no se usa IA.
- **Corregir el modelo desde aquí.** Se revisa y se aísla; se corrige en Revit.

## 5 · Fases

| Fase | Qué | Servidor / migración | Tamaño |
|---|---|---|---|
| **R1** | Pestaña «Referencias»: el itemizado del frente (que ya está en el servidor) y sus preguntas en Preguntar; preguntas guardadas en este navegador | No: solo visor | Pequeño |
| **R2** | Excel de requisitos (tipo 3) y lista de interés (tipo 2), leídos **en el navegador** sin guardarse | No | Medio |
| **R3** | Guardar requisitos y listas **en el frente**, con versiones y compartidos con el equipo (la misma tabla del itemizado, generalizada; doc 31 §5) | Migración aditiva: **tu OK** | Medio |
| **R4** | Importar **IDS** (XML) como requisitos | No | Si lo pide una entidad |

R1 y R2 se prueban en el banco con CS_SECHURA, sin publicar nada.

## 6 · Lo que decides tú

1. ¿Es esto lo que querías decir con «subir documentos para revisar el modelo»?
2. ¿Empiezo por R1 (itemizado + preguntas guardadas) y R2 (Excel de requisitos sin guardar)?
3. ¿Tienes un Excel de requisitos real, o empiezo con el ejemplo de §3.1?
