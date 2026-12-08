# Tandem frente a ALEPHIA View · revisión del visor con la misma obra (8-dic-2026)

Medido en el Chrome del dueño, con su cuenta de Tandem: instalación **ANIN_SALUD_SECHURA**, el mismo hospital que CS_SECHURA en View.
- Solo lectura.
- Lo único que se tocó fue un filtro de nivel, puesto y quitado dos veces: quedó como estaba («0 of 10»).

## 1 · Lo medido

| | Tandem (su obra) | View (CS_SECHURA, doc 23) |
|---|---|---|
| Modelos cargados | **11** | 61 |
| Fragmentos / elementos | 2.605.658 fragmentos; 142.348 filas en Inventory | 737.323 piezas |
| Motor | LMV 7.127, WebGPU | LMV 7.133, WebGPU |
| Giro 360° en 4 s: imágenes reales/s | 28–30 (3 vueltas) | 30–41 |
| Peor fotograma | 135–285 ms | 21–35 ms |
| Nítido al parar | ~110 ms | ver doc 23 |
| Clic en un filtro (Levels → Primer Nivel) hasta imagen nítida | **0,13–0,89 s** (4 clics) | **2,7–5 s** (doc 23 §3 quater) |
| Inventory hasta verse las filas | ~30–40 s | ~8,5 s |
| Corte | rayado macizo, igual que el nuestro (`displaySectionHatches = true`) | rayado macizo |

**Cómo leerlo:**
- **En Tandem solo hay 11 de los 61 modelos.** Las cifras de fragmentos no son comparables: Tandem convierte los modelos con su propia cadena.
- Durante el giro, Tandem dibuja un 3 % de los fragmentos por imagen (`getRenderProgress` 0,03).
  - En la captura tomada a mitad de giro el edificio se ve entero: dibuja primero lo grande.
- **Donde Tandem nos saca ventaja clara es en el clic de Filtros:** entre 4 y 30 veces más rápido, con la misma obra.

## 2 · Alcance que fijó el dueño: SOLO Filtros, Planilla y Docs

«Solo respecto a Filter, Planilla y Docs, nada más.»
- Lo demás que se vio queda anotado en §5 como referencia, **sin propuesta**: propiedades, barra de herramientas, buscador, fondo, menú contextual.
- Nota: la cuenta de Tandem es gratuita y limita a 10 modelos («You have reached the 10 model limit»). Por eso hay 11 y no 61.

### 2.1 Filtros (Tandem: panel Filters)

- **Velocidad:** un clic aísla un valor y deja nítido el modelo en 0,13–0,89 s. El nuestro tarda 2,7–5 s.
- **Pasar el ratón por un valor resalta esas piezas** en el modelo, antes de hacer clic. Nosotros no lo hacemos.
- **El clic aísla** (el resto queda en fantasma) y el contador dice «1 of 10». El nuestro oculta.
- **Aspecto:** hecho en local, v2 aprobada (`FILTROS_PANEL_SOBRIO.md`).

### 2.2 Planilla (Tandem: tabla Inventory, su único equivalente)

Tandem no tiene planilla de metrados. Lo más cercano es Inventory, acoplado abajo, con pestañas General / Tickets. Tiene:
- **Filtro avanzado:** campo · operador («= Equals») · valor, más «Clear filters»;
- **Editar columnas:** grupos Standard / Applied / Revit Element / Revit Type, con buscador a cada lado y «Reset default»;
- **Agrupar filas** («Group rows»);
- **Menú ⋮:** Export, Import, «Show group totals», «Show footer totals»;
- **Pie:** recuento de filas (142.348) y promedio de la columna numérica («Avg: 22.12»);
- **Casillas «Assets only» y «Follow selection»:** la tabla sigue a lo seleccionado en el modelo;
- un botón para sacarla a ventana.

Le cuesta 30–40 s llenarse con esta obra.
- **Por comparar con nuestra Planilla e Inventory**, en View con sesión iniciada: no se pudo entrar desde la pestaña de prueba.

### 2.3 Docs (Tandem: panel Documents)

- En esta cuenta está **vacío**: «There are no documents in your facility yet».
- Tiene buscador «Search documents» y «Add documents».
- Sin documentos no se puede ver cómo los enlaza a las piezas, y no se sube nada sin permiso del dueño.

## 3 · Lo que no hace falta copiar

- El tema oscuro: la identidad aprobada (D-24) es clara.
- Su Inventory: el nuestro es más rápido.

## 4 · Orden propuesto (todo en local, nada se publica sin su visto bueno)

1. **Filtros: velocidad del clic** (doc 23 §5 C) **y resaltado al pasar el ratón**.
   - `filtersCore.js` y `filterRuntimeBridge.js` tienen cambios ajenos sin commitear: hay que coordinarlo.
2. **Planilla:** comparar lado a lado con lo de §2.2 cuando haya sesión en View. Candidatos:
   - totales por grupo y al pie;
   - «seguir selección»;
   - filtro avanzado campo-operador-valor.
3. **Docs:**
   - para revisarlo, el dueño decide si se sube un documento de prueba a su Tandem;
   - si no, se deja.

## 5 · Visto, fuera de alcance (solo referencia)

- **Propiedades:** panel fijo a la derecha, con pestañas Element / Type.
- **Barra de herramientas:** menús arriba a la izquierda, con atajos de tecla.
- **Buscador** arriba al centro.
- **Menú del botón derecho** corto.
- **Barra inferior** de rótulos.
- **Fondo** gris claro.
