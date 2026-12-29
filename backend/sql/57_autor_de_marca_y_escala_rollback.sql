-- Rollback de la 57. NO es el camino normal: el rollback de un despliegue es revertir el código
-- (el backend anterior ignora estas columnas). Solo si hay que quitarlas de verdad.
-- Al quitarlas se vuelve a no distinguir entre dos personas con el mismo nombre, y se pierde la escala anterior de cada hoja.
BEGIN;
SET LOCAL lock_timeout = '5s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'AUTOR_DE_MARCA_ROLLBACK_ROLE_GUARD: va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

ALTER TABLE pdf_calibrations DROP COLUMN IF EXISTS anterior;
ALTER TABLE pdf_calibrations DROP COLUMN IF EXISTS file_version_id;
ALTER TABLE pdf_markups DROP COLUMN IF EXISTS created_by_id;
COMMIT;
