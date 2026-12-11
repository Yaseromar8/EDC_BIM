-- Vuelta atrás de 56_preguntar_claude.sql. El rollback normal es revertir el código (AGENTS.md 4.3): esto sólo se usa
-- si las tablas no llegaron a usarse. Se NIEGA si hay algo guardado.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'PREGUNTAR_CLAUDE_ROLLBACK_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
    IF to_regclass('public.preguntar_claude') IS NOT NULL
       AND EXISTS (SELECT 1 FROM preguntar_claude) THEN
        RAISE EXCEPTION 'preguntar_claude tiene datos: no se borra. Revierte el código en su lugar.';
    END IF;
    IF to_regclass('public.preguntar_claude_ajustes') IS NOT NULL
       AND EXISTS (SELECT 1 FROM preguntar_claude_ajustes) THEN
        RAISE EXCEPTION 'preguntar_claude_ajustes tiene datos: no se borra. Revierte el código en su lugar.';
    END IF;
END $$;

DROP TABLE IF EXISTS preguntar_claude_ajustes;
DROP TABLE IF EXISTS preguntar_claude;

COMMIT;
