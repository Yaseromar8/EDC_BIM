# 15 · Inventario por modelo (29-nov-2026)

**Pedido del dueño:** «Sí. Recuerda: profesional, estándar y escalable.» Es el punto 1 del doc 14.

## El problema (medido en el doc 14)

Con el hospital completo (~300.000 piezas en ~15 NWC), el inventario se servía **como un único bloque por frente**:
- El servidor lo armaba entero: 41 s de CPU en este PC; en Render, de 2 a 4 minutos, cerca del corte de 300 s.
- Cada usuario bajaba 95 MB.
- Ambas cosas se repetían **con cualquier cambio de cualquier modelo**: una versión nueva de un NWC, una edición de
  estado.
- La caché del navegador (IndexedDB) no ayudaba:
  - no guarda inventarios de más de 50.000 filas;
  - **medido ahora:** al leerlas, el clonado las devuelve 4 veces más pesadas (181 → 727 MB con el PL), porque
    duplica cada texto que el normalizador compartía.

## El diseño (el estándar de los recursos versionados)

La instantánea de cada modelo ya está **sellada** (identidad B1). De un modelo solo cambian su versión activa y su
metadata humana. Así que cada modelo se sirve como una **pieza inmutable con huella**, el mismo patrón que los
ficheros versionados de una CDN:

| Petición | Qué da |
|---|---|
| `GET /api/inventory?model_urn=F&modelos=1` | La **lista**: cada modelo con su huella y su nombre, más los `pendientes` de la Fase C. Sin caché; es barata (32 ms con 50.000 filas, PostgreSQL real). |
| `GET /api/inventory?model_urn=F&linaje=L&huella=H` | La **pieza**: las filas de ese modelo en gzip, con `ETag` y `Cache-Control: immutable`. Responde 304 si el navegador ya la tiene. Si la huella ya no es la vigente, 409 `INVENTORY_PIECE_STALE` y el visor vuelve a pedir la lista. |

**Huella de una pieza:** versión activa, generación, número de filas y su última fecha, metadata humana del modelo
(cuántas filas y la última fecha), versión de las reglas de la capa plata y formato de identidad. Cambia **solo**
cuando cambia lo que se sirve de **ese** modelo.

**Misma ruta, no rutas nuevas** (como el manifiesto y las teselas del lector):
- mismas guardias de sesión y de perímetro;
- el techo de rutas del perfil portal (`test_perfil_portal`) no se mueve.

Con dos rutas nuevas ese techo saltaba (332 → 334): por eso se cambió.

**Equivalencia exacta:** las piezas, leídas en el orden de la lista, son el cuerpo de `/api/inventory`:
- mismo orden: frente, linaje, versión y elemento;
- mismas filas;
- misma capa plata (los ejes MEP de Navisworks, fuera);
- sin los modelos pendientes.

En el visor, un solo normalizador las lee seguidas, así que el resultado es el mismo que antes.

**Visor (`lib/inventarioPorModelo.js`):**
- Pide la lista y, para cada modelo, busca la pieza en la **Cache API** del navegador (la caché estándar de
  respuestas HTTP), con la huella en la dirección. Si no está, la pide y la guarda **comprimida**.
- Mientras lee una pieza, ya pide la siguiente.
- Al terminar, borra de la caché las piezas de ese frente que ya no están en la lista.
- **Al cerrar sesión, la caché se borra.**
- Si algo no está disponible devuelve null y se usa la lectura del frente entero de siempre. Eso pasa con un
  servidor anterior, un enlace compartido, un navegador sin `DecompressionStream` o un fallo de red.
- Lo usan la apertura y la **recarga tras una extracción**: subir un NWC nuevo baja solo ese NWC.

**Ceder la pantalla (`lib/inventarioPorFilas.js`):**
- Una pieza que sale de la caché llega sin esperas de red: sin pausas, un modelo de 50.000 piezas congelaría la
  pantalla.
- El lector cede cada ~40 ms de trabajo.
- Probado con un mutante: sin la pausa, 407 ms de pantalla congelada y la prueba falla; con la pausa, pasa.

## Pruebas

| Banco | Resultado |
|---|---|
| `backend/tests/test_inventario_por_modelo.py` | 17/17: equivalencia con el frente entero (con capa plata), formato, versión ajena, lista y huella (determinista; cambia con cada cosa que cambia lo servido), 304, 409, pendientes, comparación, sin permiso, parámetros, ruta de siempre intacta |
| **`backend/herramientas/ensayo_inventario_por_modelo.py`** · **PostgreSQL 18 real**, clúster nuevo y desechable | **6/6 PASS**: piezas = frente entero; una edición cambia solo su huella; una versión nueva cambia solo la suya; Fase C; 409/gzip/304; a escala, 50.000 filas: lista 32 ms, pieza 3,7 s en frío y 33 ms en caliente. *Límite: la autorización se sustituye (no cambia y la cubre `ensayo_inventory_b1_integrado`).* |
| `frontend-react/pruebas/inventarioPorModelo.prueba.mjs` | 41/41: idéntico al frente entero; segunda apertura sin bajar nada; versión nueva baja solo ese modelo; otra obra intacta; caducada; respaldo al de siempre; orden; no congela (con mutante); cerrar sesión |
| Suite backend | **3.154 pasan, 1 falla ajena** (`test_reconstruccion_desde_cero`: tablas de Tableros y revisión CAD que el bootstrap no crea, del WIP del disco) |
| Bancos del visor | todos en verde salvo las 4 ajenas de siempre (`interacciones` ×2 por cambios en `InventoryDataGrid.jsx`, Playwright y la entrada de datos de `b5BackendPayload`) |
| **Navegador real** (Chrome del escritorio, dos orígenes como en producción, `read_inventory_request` real, PL de 52.000 piezas en 3 modelos) | §Navegador |

## Navegador

Chrome del escritorio, con el panel del navegador oculto (pestaña en segundo plano: los tiempos son orientativos). La
huella de comprobación se calcula **fuera** del tiempo medido; en la primera vuelta estaba dentro y daba tareas
largas que no eran de la carga.

| Mismo inventario (52.000 piezas, 3 modelos) | Tiempo | Tarea más larga (pantalla sin responder) |
|---|---|---|
| Frente entero (como hoy) | 30 s | — |
| Por modelo, primera vez (red) | 11,3 s | 58 ms |
| Por modelo, otra vez (caché local) | **6,1 s** | 85 ms |
| Versión nueva de IE.nwc | 8,3 s | 69 ms |

Además, mismo inventario por las dos vías:
- **Mismo resultado:** la misma huella de filas y de esquema.
- **Segunda apertura:** solo se pide la lista y los 3 modelos salen de la caché local.
- **Versión nueva de IE.nwc:** se pide la lista y **solo** esa pieza. La caché sigue con 3 piezas: la vieja se
  borró.
- **Cerrar sesión:** la caché desaparece.

## Lo que esto NO resuelve todavía (doc 14)

- **La memoria en el navegador:** el hospital completo sigue ocupando ~2 GB. Lo siguiente es la tabla sin copia.
- **El clic de filtro:** 2,6 s con 300.000 piezas. Pide el índice columnar (F1.4).
- **Normalizar** sigue costando ~0,25 ms por pieza la primera vez y también al leer de la caché. Lo que la caché
  ahorra es la red y el servidor.

## Ficheros (en local, sin commit)

- **Backend:**
  - `inventory_http.py`, con la Fase C del doc 13 y esto. En disco era idéntico a `origin/main` antes de la Fase C:
    sube entero.
  - `tests/test_inventario_por_modelo.py`.
  - `herramientas/ensayo_inventario_por_modelo.py`.
  - **`server.py` no cambia.**
- **Visor:**
  - Ficheros nuevos: `lib/inventarioPorModelo.js` y `pruebas/inventarioPorModelo.prueba.mjs`.
  - `lib/inventarioPorFilas.js` (ceder la pantalla) y `utils/apiFetch.js` (borrar la caché al caducar la sesión):
    en disco eran idénticos a `origin/main`, así que suben enteros.
  - `App.jsx`: **solo los tramos propios** sobre `origin/main`, porque lleva WIP ajeno: import,
    `inventarioPorModeloDelFrente`, la precarga, la recarga reactiva y `handleLogout`.
- **Orden al publicar:** primero el backend y después el visor. El visor nuevo con el backend viejo funciona igual que
  hoy: la lista da 404 y se usa el frente entero.
