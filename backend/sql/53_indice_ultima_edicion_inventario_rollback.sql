-- Vuelta atrás de 53_indice_ultima_edicion_inventario.sql. El rollback normal es revertir el código (AGENTS.md 4.3).
-- Quita el índice: no tiene datos propios, no se pierde nada. CONCURRENTLY: sin transacción, como la 53.
DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'INDICE_ULTIMA_EDICION_ROLLBACK_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

SET lock_timeout = '5s';
DROP INDEX CONCURRENTLY IF EXISTS inventory_identity_b1.b1_occurrences_snapshot_updated_idx;
RESET lock_timeout;
