# 19 · El inventario del hospital dejó de cargar tras extraer eléctricas (29-nov-2026)

## Qué pasó (producción, registros de Render)

- **17:07–17:24 (hora de Perú):** extracción del NWC de eléctricas, `100017-CNSG001-131-ZZ-MD-EE-100010.nwc`.
  - De 317.323 relaciones salen 124.201 piezas; se descartan 193.123 nodos padre.
  - El guardado tardó **16,5 min**. `COMPLETADO: 124201 activos insertados en PostgreSQL`.
- **Desde las 17:29:** todas las lecturas de inventario de 1_CENTRO_SALUD mueren a los ~31 s con
  `canceling statement due to statement timeout` → 503 `INVENTORY_UNAVAILABLE`.
  - Caen la lista por modelos (`?modelos=1`), la versión (`/version`) y el frente entero.
  - La Planilla se queda en «Loading inventory data…».
  - Los reintentos del visor ocupan el servidor 30 s cada uno, y las demás rutas se vuelven lentas (hasta 8 s).

## Causa

Las tres lecturas calculan, para saber si el inventario cambió, **cuántas filas** tiene cada versión activa y **cuándo
fue su última edición**: `count(*)` y `max(updated_at)` sobre `inventory_identity_b1.occurrences`. El renombrado de
un elemento escribe ahí, y por eso la huella mira `updated_at`.

`occurrences` no tiene un índice que contenga `updated_at`, así que la consulta lee del disco **todas las filas del
frente**, con sus ~200 propiedades:
- con 68.745 filas eran ~3 s (`LENTO GET /api/inventory -> 3365 ms`);
- con ~193.000, más que el límite de 30 s (`statement_timeout`, db.py).

**Sin demostración en producción, por inferencia:** no hay acceso de lectura a los registros de Cloud SQL con el texto
de la sentencia cancelada. La deducción se apoya en que esa consulta es lo único caro que tienen en común las tres
rutas que fallan; el resto de lo que comparten son consultas por clave primaria de tablas pequeñas.

## Arreglo

**Migración 53** (`backend/sql/53_indice_ultima_edicion_inventario.sql`):
- un índice `occurrences (scope_id, source_lineage, source_urn, updated_at)`, creado con `CREATE INDEX CONCURRENTLY`
  (sin bloquear lecturas ni escrituras);
- no abre transacción, comprueba que lo aplica `ecd_migrator` y verifica al final que el índice es **válido**;
- se puede aplicar dos veces. El rollback quita el índice, que no tiene datos propios.

**Código** (`backend/inventory_http.py`, `_revision_state` y `_piezas`): las mismas dos cifras, exactas, sin leer
las filas.
- **Filas:** `snapshots.row_count` de la versión activa. La instantánea está sellada: sus filas no se añaden ni se
  borran después de publicarla.
- **Última edición:** `max(updated_at)` de cada versión, que con el índice es leer una entrada.
- Como las cifras son las mismas, **las huellas no cambian**: la caché de los navegadores sigue valiendo.

## Pruebas

- **Inventario:** 121/121 sin tocar ninguna prueba (por modelo, parcial, por revisión, Navisworks, ejes, sin memoria y
  cuál falta).
- **Suite:** 3.154 pasan; 1 falla ajena, la de siempre (`test_reconstruccion_desde_cero`).
- **Ensayo contra PostgreSQL 18 real, clúster nuevo y desechable** (`herramientas/ensayo_inventario_por_modelo.py`):
  **10/10**. Con un modelo de 60.000 filas de 200 propiedades:
  - **6 · mismas cifras** que la consulta anterior (filas y última edición).
  - **7 · la migración 53 se aplica con `psql -f`, dos veces**, y `pg_index.indisvalid` es verdadero.
  - **8 · plan de ejecución:**

    | Consulta | Páginas leídas | Tiempo (en memoria) | ¿Usa el índice? |
    |---|---|---|---|
    | Anterior, sin índice (producción hoy) | 2.142 | 39 ms | — |
    | Anterior, con índice | 1.578 | 30 ms | no |
    | **Nueva, con índice** | **19** | **0,3 ms** | **sí** |

    En local todo está en memoria. En producción son ~193.000 filas más anchas en el disco de la base en la nube: ahí la
    anterior pasa de 30 s, y la nueva sigue leyendo unas pocas entradas.
  - **9 · renombrar un elemento** cambia la huella de su modelo y la revisión del frente, con el índice.

## Orden para publicar

1. **Migración 53**, a mano, como `ecd_migrator`, en la base de producción. Sin el índice, el código nuevo tarda lo
   mismo que el actual: no empeora, pero tampoco arregla.
2. Push del backend.
3. Manual Deploy del backend.
4. Verificar con `/api/health` y abrir CENTRO_SALUD.

## Pendiente, no urgente

- **El guardado tardó 16,5 min** para 124.201 filas: lotes de `INSERT`. Con `COPY` suele ser varias veces más
  rápido.
- La lectura del frente entero (`_construir_cuerpo`), con un frente tan grande, puede acercarse a los 30 s. La lectura
  por modelo, la que usa el visor, no tiene ese problema.
- Los reintentos del visor ante un 503 multiplican la carga: cuando el fallo es un tiempo agotado, no conviene
  reintentar tres veces.
