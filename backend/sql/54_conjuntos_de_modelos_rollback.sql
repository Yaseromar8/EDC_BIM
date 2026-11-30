-- Vuelta atrás de 54_conjuntos_de_modelos.sql. El rollback normal es revertir el código (AGENTS.md 4.3): esto sólo se
-- usa si la tabla no llegó a usarse. Se NIEGA si hay algún conjunto guardado.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'CONJUNTOS_DE_MODELOS_ROLLBACK_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
    IF to_regclass('public.conjuntos_de_modelos') IS NOT NULL
       AND EXISTS (SELECT 1 FROM conjuntos_de_modelos) THEN
        RAISE EXCEPTION 'conjuntos_de_modelos tiene datos: no se borra. Revierte el código en su lugar.';
    END IF;
END $$;

DROP TABLE IF EXISTS conjuntos_de_modelos;

COMMIT;
