# 20 · Modelos pesados: qué copiar de ACC y Tandem (2-dic-2026)

**Pedido del dueño:** «¿Qué necesitamos mejorar o copiar de cómo funcionan ACC y Tandem para modelos pesados?»
Caso real: el hospital de Sechura, con 68 RVT propios (~31 GB) en 16 especialidades.

Este documento resume y ordena lo ya investigado en `docs/investigacion/reports/Modelos BIM grandes fluidos en web.md`,
`docs/investigacion/reports/Navegación fluida con modelos federados.md` y los docs 06, 07 y 14 de esta carpeta. No
hay medición nueva.

## 1 · Cómo lo hacen ellos

| | ACC / Tandem | ALEPHIA hoy |
|---|---|---|
| **Qué se federa** | Modelos sueltos, uno por especialidad. Tandem los añade uno a uno a la instalación | Igual (frente con varios modelos) ✔ |
| **Qué se carga al abrir** | Solo lo elegido: casillas en ACC, «Load States» en Tandem | Conjuntos por especialidad (`5e3b9299`) ✔ |
| **Geometría** | Visor de Autodesk, SVF2 en streaming y caché en el disco del navegador | Lo mismo ✔ |
| **Propiedades** | **Se quedan en el servidor**. Al navegador baja la ficha de lo seleccionado o la columna de un filtro (Tandem `/scan`) | **Bajan todas, de todas las piezas**, al abrir (hospital: 77 s, 1–2 GB) ✘ |
| **Cálculos sobre todo el modelo** | En el servidor | En el navegador (Planilla, Filtros, temas) ✘ |
| **Modelos grandes en 3D** | «Large Model Experience» del visor (niveles de detalle) | Sin activar ✘ |
| **Procesar modelos nuevos** | Servicios aparte | Dentro del mismo servidor que atiende Docs y el visor ✘ |
| **Vínculos de Revit** | Cada especialidad es su propio modelo | Con NWC o RVT publicado con vínculos, piezas repetidas. Se resuelve con el RVT anfitrión (sincronizador, docs/visor/85) |

**Ya está hecho:** inventario por modelo con caché (`83efbe25`), tabla sin copia y listas sin trabajo repetido
(`a8cea552`), Filtros solo con las columnas pedidas (`77752165`), una fila por elemento en NWC (`4fc1cbaa`) y Conjuntos
(`5e3b9299`).

## 2 · Lo que falta, en orden

| # | Qué | Qué se nota | Tamaño | Riesgo |
|---|---|---|---|---|
| 1 | **Modo «ver todo, solo 3D»**: abrir todos los modelos sin bajar nuestro inventario. Las propiedades al hacer clic las da el visor de Autodesk | Recorrer el hospital entero como en ACC | Pequeño | Bajo: no toca nada de lo que ya existe |
| 2 | **Large Model Experience** + tope de memoria del visor según el equipo | 3D fluido con muchos modelos | Pequeño (activar y medir) | Pide más memoria; no en tabletas |
| 3 | **Datos a demanda**: al abrir, solo un índice con las 10–20 columnas que se usan; la ficha completa al seleccionar; una columna más al filtrar o colorear por ella; totales de la Planilla calculados en el servidor | Planilla y Filtros con el hospital entero | **Grande**: toca Planilla, Filtros, temas, 4D, Tablero y la exportación a Excel | Alto: hay que adaptar cada pantalla |
| 4 | **Extracción en un proceso aparte, con cola** (de uno en uno, reintento solo) | Subir muchos modelos sin tumbar Docs ni el visor | Mediano | Una instancia más en Render (coste) |
| 5 | `skipPropertyDb`: que el visor no baje la base de propiedades de Autodesk de cada modelo | −80 % de memoria por modelo en el navegador | Grande | Solo tras el 3 |

**Lo que no depende de nosotros:** el equipo de quien abre. El hospital completo con 16 GB de RAM y tarjeta gráfica va;
en un portátil básico o una tableta no irá fluido, tampoco en ACC.

## 3 · Recomendación

1. **1 y 2 primero**: son baratos y dan «ver el hospital completo» pronto. Se miden en local con los NWC del hospital,
   antes y después (tiempo hasta ver, memoria, imagen completa tras moverse).
2. **4** antes de cargar las 16 especialidades en producción: es lo que protege al servidor.
3. **3** es el salto al nivel Tandem. Se decide con los números de 1 y 2: solo hace falta si se quiere la Planilla y
   los Filtros sobre el hospital entero a la vez.
