-- ============================================================================
-- 53 · LA ÚLTIMA EDICIÓN DE CADA MODELO, SIN LEER TODAS SUS FILAS (docs/rendimiento/19)
-- ============================================================================
--
-- QUÉ PASÓ (29-nov-2026, producción)
--   Tras extraer el NWC de eléctricas del hospital (124.201 piezas), el frente 1_CENTRO_SALUD pasó a ~193.000
--   filas de inventario y TODAS sus lecturas (lista por modelos, versión y frente entero) morían a los 30 s:
--   «canceling statement due to statement timeout». Para saber si el inventario cambió, el servidor calcula la
--   fecha de la última edición de cada modelo (`max(updated_at)`: un renombrado escribe en `occurrences`), y sin
--   un índice que la contenga eso obliga a leer del disco TODAS las filas del frente, con sus ~200 propiedades.
--   Con 68.745 filas eran ~3 s; con 193.000, más que el límite de 30 s.
--
-- QUÉ HACE
--   Un índice: (frente, linaje, versión, updated_at). Con él, la última edición de una versión es leer UNA entrada
--   del índice. El número de filas ya no se cuenta: está en `snapshots.row_count` (la instantánea es sellada).
--   No cambia ningún dato ni ninguna tabla.
--
-- CÓMO SE APLICA
--   A mano, como ecd_migrator, ANTES de desplegar el backend que lo usa (AGENTS.md 4.3).
--   CONCURRENTLY: no bloquea lecturas ni escrituras mientras se construye. Por eso este fichero NO abre
--   transacción: hay que ejecutarlo tal cual (psql -f, o sentencia a sentencia), no dentro de BEGIN/COMMIT.
--   Se puede aplicar dos veces.
--   Si la construcción se corta, PostgreSQL deja el índice INVÁLIDO: la comprobación del final lo dice; en ese
--   caso, 53_indice_ultima_edicion_inventario_rollback.sql y otra vez este.
--
-- VUELTA ATRÁS
--   El rollback normal es revertir el código (AGENTS.md 4.3). El rollback de este fichero quita el índice: no
--   tiene datos propios, no se pierde nada.
-- ============================================================================

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'INDICE_ULTIMA_EDICION_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

SET lock_timeout = '5s';
SET statement_timeout = '30min';

CREATE INDEX CONCURRENTLY IF NOT EXISTS b1_occurrences_snapshot_updated_idx
    ON inventory_identity_b1.occurrences (scope_id, source_lineage, source_urn, updated_at);

-- Comprobación: el índice existe y es VÁLIDO (si la construcción se cortó, no lo es).
DO $$
DECLARE valido boolean;
BEGIN
    SELECT i.indisvalid INTO valido
      FROM pg_index i
     WHERE i.indexrelid = to_regclass('inventory_identity_b1.b1_occurrences_snapshot_updated_idx');
    IF valido IS NULL THEN
        RAISE EXCEPTION 'b1_occurrences_snapshot_updated_idx no existe';
    ELSIF NOT valido THEN
        RAISE EXCEPTION 'b1_occurrences_snapshot_updated_idx quedó INVÁLIDO: aplica el rollback y vuelve a aplicar la 53';
    END IF;
    RAISE NOTICE 'b1_occurrences_snapshot_updated_idx: válido';
END $$;

RESET statement_timeout;
RESET lock_timeout;
