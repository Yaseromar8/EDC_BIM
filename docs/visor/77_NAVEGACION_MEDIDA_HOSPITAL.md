# 77 · Navegación con el hospital completo: qué la frena, medido (29-nov-2026)

**Contexto:** con los 14 NWC del hospital subidos, el dueño dice: «se ve lenta la navegación, así no podré auditar».
Es la Etapa 0 del informe `docs/investigacion/reports/Navegación fluida con modelos federados.md`.

## Banco

`frontend-react/herramientas/bancoNavegacion.js`. **No es código del producto:** se inyecta en una pestaña del visor ya
cargada.
- **Imagen completa:** la cámara salta a 6 posiciones **fijas** (calculadas sobre el centro y el tamaño de lo visible,
  no sobre la cámara del usuario). Se mide el tiempo hasta `FINAL_FRAME_RENDERED_CHANGED_EVENT` con
  `finalFrame=true`, que es lo que el usuario ve como «tarda en dibujarse».
- **Órbita:** 150 cuadros girando 90°; se miden los fps y los bloqueos.
- **Memoria:** montón JS.
- Al terminar restaura la cámara y las preferencias.

Se ejecutó en el Chrome del dueño, en producción (`440ee9cb`, LMV 7.x), con 1_CENTRO_SALUD: **13 modelos cargados y
692.447 fragmentos**. Por modelo: EE 216.578, PL 86.522, AR 71.283, DT 64.964, SC 61.003, FS 52.487, ME 45.834,
MD 27.263, IT 25.375, ST 19.035, MG 12.551, FS-30 5.198 y LS 4.354.

## Resultado 1 · Los efectos visuales NO son la causa

| Escenario | Imagen completa, mediana / máx (ms) | Órbita fps | Memoria (MB) |
|---|---|---|---|
| actual | 300 / 591 | 143 | 3.028 |
| sin sombra ambiental | 1.453 / 1.940 | 143 | 3.071 |
| sin aristas | 1.021 / 1.147 | 143 | 3.142 |
| sin sombra de suelo | 429 / 672 | 143 | 3.033 |
| sin los tres | 1.245 / 1.322 | 72 | 3.071 |
| presupuesto de fotograma 33 ms (en vez de 100) | 1.528 / 1.729 | 72 | 3.136 |
| sin los tres + 33 ms | 1.402 / 2.394 | 143 | 3.221 |
| **actual (repetido)** | **2.191 / 3.840** | 72 | 3.026 |

Con los **mismos** ajustes, la mediana pasa de 300 a 2.191 ms entre la primera y la última vuelta. Esa variación es
mayor que cualquier diferencia por quitar efectos, y quitarlos no mejora de forma constante. **Conclusión:** apagar
sombras o aristas, o cambiar el presupuesto de fotograma, no es la palanca. Coincide con el intento revertido que se
describe en `Viewer.jsx` («calidad adaptativa al movimiento»). Las Etapas 1 y 2 del informe (efectos) **bajan de
prioridad**.

La órbita en sí no se congela: 72–143 fps, sin bloqueos de más de 100 ms. Lo que se percibe como lentitud es la
imagen que tarda en completarse.

## Resultado 2 · El número de modelos SÍ lo es

| Situación | Imagen completa, ms (6 posiciones) |
|---|---|
| 13 visibles | 826 / 309 / 211 / 167 / 168 / 175 (en otras vueltas, hasta 3.840) |
| **4 visibles** (AR, ST, PL, ME; 9 ocultos) | 191 / 92 / 87 / 139 / 89 / 93 · repetido: 80 / 86 / 79 / 85 / 80 / 82 |
| **4 cargados** (9 descargados con `unloadModel`) | 104 / 79 / 86 / 85 / 82 / 79 · repetido: 81 / 84 / 76 / 79 / 88 / 80 |

Con 4 modelos, la imagen completa sale en **~80 ms, y estable**. Ocultar ya da esa ganancia de dibujo; descargar,
además, libera la memoria de esos modelos.

El montón JS no lo refleja: la geometría vive fuera del montón y el inventario, ~1,7 GB, sigue entero. Medir la memoria
de la GPU y de la geometría queda pendiente.

## Qué se hace

**Etapa 3 del informe primero:** separar **cargado** de **visible**, como ACC y Tandem:
- conjuntos por disciplina;
- un conjunto por defecto del frente;
- descarga real de lo que no se usa.

Las Etapas 1 y 2 (efectos) quedan detrás, sin datos que las respalden.
