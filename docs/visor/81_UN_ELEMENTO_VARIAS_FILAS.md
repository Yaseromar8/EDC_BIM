# 81 · Un elemento de Revit, varias filas: medido y propuesta

30-nov-2026 · análisis y luego construido EN LOCAL, sin commit (§5) · pedido del propietario: «hay ID repetidos, ¿por qué?… mejorémoslo
profesionalmente».

## 1 · Lo medido (hospital, CENTRO_SALUD, AR + ST + PL + ME, inventario en memoria, solo lectura)

Al exportar a NWC, Navisworks parte cada elemento de Revit en piezas, **una por material**; el inventario guarda cada
pieza como una fila. Todas las piezas de un elemento llevan el mismo `Id::IntegerValue` (el ElementId de Revit).

| | Cantidad |
|---|---|
| Filas del inventario | 151.259 |
| Elementos de Revit (linaje + `Id::IntegerValue`) | 104.182 |
| Elementos en 2 o más filas | 33.839 (80.702 filas): 26.168 en 2, 6.683 en 3, 404 en 4, … 214 en 10 o más |
| Filas sin `Id::IntegerValue` | 214 |
| Piezas hermanas en el árbol del NWC (mismo camino salvo el último tramo) | 24.063 de 33.839 |
| `Id::IntegerValue` = `ID de elemento::Value` | 140.034 de 151.045 |

**Qué cambia entre las piezas de un elemento:** lo de la pieza: `Item::Name` y `Item::Material` (99 %), `Material de
Revit::*` (nombre 99 %, color 96 %, propiedades mecánicas 30 %).

**Cantidades (valores con unidad):** 1.348 columnas son **idénticas en todas las piezas** de cada elemento (son del
elemento: longitud, área, volumen, elevación, posición…): sumar filas las cuenta 2, 3 o más veces. Solo unas pocas son
**de cada pieza** y cambian entre ellas: `Componente::Área` (distinta en 5.275 de 25.978 elementos),
`Componente::Longitud` (92 de 26.334), `Componente::Volumen` (47 de 6.294). Ejemplo: «MAT//TJ-TARRAJEO EN COLUMNAS
E=15MM» con 2,777 ft² en el material TARRAJEO y 29,946 ft² en BASE IMPRIMANTE.

**Metrado (Partidas):** filas con `Tipo Personalizar::CGM_Código de Partida`: **101.014**; elementos distintos:
**77.022**; elementos contados en más de una fila: **19.445** (1,31× de media; 2–3× en los que se parten). La vista
Partidas trata cada fila como un elemento (`und → 1 por elemento`), así que hoy sobrecuenta en los NWC.

Aparte, para revisar: las cantidades de `Componente::*` vienen en **pies** (ft, ft², ft³).

## 2 · La causa de fondo: el extractor

`backend/routes/inventory.py` (`extract_metadata_task`, «FILTRO DE COHERENCIA») guarda solo los nodos **hoja** del
árbol y les copia las propiedades de sus antepasados (`deep_merge`). En un RVT la hoja es el elemento. En un NWC no:
el **elemento** es el nodo padre (el «objeto compuesto», el que el visor selecciona —por eso la Planilla dice «1 sin
fila en la planilla»—) y las hojas son sus piezas por material, que heredan todas las propiedades del elemento. El
propio código ya lo anota para los PL («cada elemento es padre de su pieza de geometría, y los padres son más que las
piezas»).

## 3 · Lo profesional: la fila ES el elemento, desde la extracción

Como en Navisworks (resolución de selección «último objeto») y en ACC/Tandem: el inventario guarda **una fila por
elemento** —el nodo que lleva el ElementId de Revit—, con sus propiedades una sola vez; lo que es de cada pieza
(material, `Componente::*`) va como desglose de esa fila. Así la Planilla, las Partidas, Filtros, el Excel y la
selección del visor hablan de la misma cosa, sin reglas deducidas en pantalla.

Lo que exige, en orden:
1. Extractor: en un NWC, la fila es el nodo elemento (el padre de las piezas de geometría que lleva el ElementId), no
   cada hoja; el desglose por pieza se guarda dentro de la fila. RVT, IFC y DWG, como hoy.
2. Volver a extraer los NWC (los del hospital: ~16 min cada uno grande, con lo que hay hoy).
3. Lo escrito a mano por fila (Status, Vaciado_Nro, campos propios) está por pieza: pasarlo a su elemento sin perder
   nada; si dos piezas de un elemento tienen valores distintos, se avisa y no se elige.
4. Planilla: «Componente::*» por material en el desglose; Partidas «und» = 1 por elemento.

## 4 · Primera propuesta (descartada como solución de fondo)

Lo de abajo arregla las cifras en pantalla agrupando por `Id::IntegerValue`, pero el dato de origen sigue siendo por
pieza: queda como apaño si no se puede volver a extraer.

1. **Identidad del elemento:** linaje del modelo + `Id::IntegerValue` (la propiedad estándar del exportador de
   Navisworks para el ElementId). Sin ella (otros formatos), cada fila sigue siendo un elemento, como hoy.
2. **Planilla · Elementos:** «Por elemento» (por defecto) / «Por pieza». Por elemento, una fila por elemento; si una
   columna es igual en todas sus piezas, ese valor; si no, «Varios (n)», desplegable para ver las piezas.
3. **Cantidades por elemento, decididas por los datos de cada columna:** una columna que en el modelo es siempre igual
   entre las piezas de un elemento es del elemento → **cuenta una vez**; una que cambia entre piezas (p. ej.
   `Componente::Área`) es de la pieza → **se suman sus piezas**. Se enseña en la cabecera de cada columna.
4. **Partidas (metrado):** «und» = 1 por elemento; longitudes, áreas y volúmenes con la regla del punto 3. Un aviso con
   cuántos elementos se contaban de más, para que el cambio de cifras sea rastreable.
5. **Excel**, sumas y conteos con la misma regla. El visor, Filtros y la selección no cambian.

## 5 · Lo construido (30-nov, en local, sin commit) y lo medido en el navegador

Variante de §3 elegida al construir: **el extractor apunta en cada pieza a qué elemento pertenece y la Planilla junta
las piezas**; en la base la fila sigue siendo la pieza. Así no hay que mover nada de lo escrito a mano (§3 punto 3) y
el visor, Filtros, las Vistas guardadas y la selección siguen hablando de las mismas filas que hoy.

**Regla del elemento** (`backend/elemento_de_pieza.py`, 8 pruebas): el nodo más cercano —la propia pieza o un
antepasado— con su PROPIO `Id › IntegerValue`, sin subir por encima de una colección (File, Layer, Collection, Group).
No basta con el ElementId: el mismo número aparece en otro RVT vinculado (medido en PL). El extractor
(`routes/inventory.py`) guarda el resultado en `__node__::__elemento__` de cada pieza.

**Planilla** (`lib/elementosDelInventario.js`, 28 casos):
- «Por elemento» (por defecto; solo aparece si hay piezas que juntar): una fila por elemento. Lo que es igual en todas
  sus piezas, una vez; lo que cambia (material, nombre de la pieza…), listado «A · B» como texto, ni sumado ni elegido.
- Clic en la fila de un elemento → se eligen sus piezas en el 3D. Elegir en el 3D (una pieza, el elemento o un nodo
  intermedio) → su fila. Editar una celda, o en bloque, escribe en todas sus piezas.
- La fila de cada elemento se reutiliza mientras sus piezas no cambien (ni se editen: revisión del inventario y claves
  escritas en sitio).

**Medido en el banco** (hospital, 4 modelos, elemento calculado con el árbol del visor y la misma regla, porque el dato
real llega al reextraer):

| | Resultado |
|---|---|
| Filas | 151.259 piezas → **114.160** elementos (29.526 de 2 a 9 piezas) |
| Tarrajeo de columna 1/11/0/9/46 | una fila, material «TARRAJEO · CZO · PINTURA» |
| Elegir en el 3D / clic en la fila | su única fila / sus piezas en el 3D |
| Abrir la Planilla | publicado 44,4 s · local sin dato de elemento 44,5 s · local con elementos **48,8 s** |
| Cambiar «Por elemento» | a piezas 45 s · a elementos 29 s (el coste de rehacer la tabla, el mismo que ya tiene lo publicado) |

**Tres defectos encontrados y arreglados al probarlo:**
1. «1 sin fila en la planilla» al elegir un elemento en el 3D. Ya pasaba antes: el 3D manda el nodo del elemento (o un
   Composite intermedio) además de sus piezas, y se contaba como «sin fila». Ahora solo cuenta lo que no es de ninguna
   fila elegida.
2. El clic en la fila de un elemento no elegía nada: el diccionario del visor solo conoce piezas.
3. **Regresión mía, del arreglo de fechas (docs/visor/80):** abrir la Planilla pasó de 44 s a **196 s**, porque para
   cada columna visible se recorrían las 151.000 filas. Bisecado: publicado 44,4 s; publicado + solo mis cambios,
   bloqueado más de 2,5 min; con la pregunta perezosa (solo se recorre la columna cuando aparece un «AAAAMMDD»), 44,5 s.

**Pendiente, en orden:**
1. Reextraer los NWC del hospital para que llegue el dato real (autorización del propietario). Elementos esperados por
   la regla: PL 34.197 · ST 16.343 · ME 26.875 · AR 36.745.
2. Las cantidades que son de cada pieza (`Componente::Área`, etc.) hoy salen listadas en la fila del elemento, no
   sumadas (§1 dice que deberían sumarse). Por decidir con el propietario.
3. La Planilla tarda ~45 s en abrir con 151.000 filas, y lo mismo cada vez que cambia lo filtrado: es anterior a este
   trabajo y merece su propio frente.
