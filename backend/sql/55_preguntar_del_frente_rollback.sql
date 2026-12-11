-- Vuelta atrás de 55_preguntar_del_frente.sql. El rollback normal es revertir el código (AGENTS.md 4.3): esto sólo se
-- usa si las tablas no llegaron a usarse. Se NIEGA si hay algo guardado.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'PREGUNTAR_DEL_FRENTE_ROLLBACK_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
    IF to_regclass('public.preguntar_del_frente') IS NOT NULL
       AND EXISTS (SELECT 1 FROM preguntar_del_frente) THEN
        RAISE EXCEPTION 'preguntar_del_frente tiene datos: no se borra. Revierte el código en su lugar.';
    END IF;
    IF to_regclass('public.preguntar_no_entendidas') IS NOT NULL
       AND EXISTS (SELECT 1 FROM preguntar_no_entendidas) THEN
        RAISE EXCEPTION 'preguntar_no_entendidas tiene datos: no se borra. Revierte el código en su lugar.';
    END IF;
END $$;

DROP TABLE IF EXISTS preguntar_no_entendidas;
DROP TABLE IF EXISTS preguntar_del_frente;

COMMIT;
