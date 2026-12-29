-- 57: cada marca de PDF guarda la CUENTA de quien la dibujó, y la escala fijada a mano, de qué versión es y cuál había antes.
--     Migración manual como ecd_migrator, ANTES de desplegar el backend que la usa (docs/archivos/40 y 41).
--
-- POR QUÉ
-- -------
-- La marca solo guardaba el nombre de su autor. Dos personas que se llaman igual veían los borradores la una de la otra y
-- podían cambiarlos, publicarlos o borrarlos. El lector de DWG ya guarda la cuenta (cad_review_marks.created_by_id).
-- La escala fijada a mano la usa toda la obra para medir: al cambiarla se perdía la anterior, y en una versión nueva del plano
-- nadie sabía que la escala venía de la vieja.
--
-- QUÉ HACE Y QUÉ NO
-- -----------------
-- Aditiva: añade `created_by_id` (nula = no se sabe la cuenta). `created_by` no cambia: es el nombre con el que se firmó.
-- Las marcas que ya existen toman la cuenta SOLO si ese nombre lo lleva una única cuenta. Con un nombre repetido, o de nadie,
-- se quedan sin cuenta y se rigen por el nombre, como hoy: no se adivina. Al final dice cuántas hay de cada clase.
-- `pdf_calibrations` gana `file_version_id` (en qué versión se fijó) y `anterior` (la que había). Las que ya existen se quedan
-- con las dos en blanco: no se sabe. El historial completo va al registro de actividad de la obra.
-- No borra nada. Se puede repetir sin daño.
-- Sin clave foránea, como `publicado_por`: no cambia lo que pasa al purgar una cuenta.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'AUTOR_DE_MARCA_ROLE_GUARD: el DDL va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

ALTER TABLE pdf_markups ADD COLUMN IF NOT EXISTS created_by_id INTEGER;
ALTER TABLE pdf_calibrations ADD COLUMN IF NOT EXISTS file_version_id UUID;
ALTER TABLE pdf_calibrations ADD COLUMN IF NOT EXISTS anterior JSONB;

UPDATE pdf_markups m
   SET created_by_id = u.id
  FROM (SELECT name, min(id) AS id FROM users GROUP BY name HAVING count(*) = 1) u
 WHERE m.created_by_id IS NULL
   AND m.created_by = u.name;

DO $$
DECLARE
    con_cuenta integer;
    repetidas  integer;
    de_nadie   integer;
BEGIN
    SELECT count(*) INTO con_cuenta FROM pdf_markups WHERE created_by_id IS NOT NULL;
    SELECT count(*) INTO repetidas FROM pdf_markups m WHERE m.created_by_id IS NULL
       AND EXISTS (SELECT 1 FROM users u WHERE u.name = m.created_by);
    SELECT count(*) INTO de_nadie FROM pdf_markups m WHERE m.created_by_id IS NULL
       AND NOT EXISTS (SELECT 1 FROM users u WHERE u.name = m.created_by);
    RAISE NOTICE 'Marcas con cuenta: %. Sin cuenta por nombre repetido: %. Sin cuenta porque nadie lleva ese nombre: %.',
        con_cuenta, repetidas, de_nadie;
    IF EXISTS (SELECT 1 FROM (VALUES ('pdf_markups', 'created_by_id'), ('pdf_calibrations', 'file_version_id'),
                                     ('pdf_calibrations', 'anterior')) c(tabla, columna)
                         CROSS JOIN unnest(ARRAY['SELECT', 'INSERT', 'UPDATE']) permiso
                WHERE NOT has_column_privilege('ecd_app', tabla, columna, permiso)) THEN
        RAISE EXCEPTION 'ecd_app no puede usar las columnas: no se aplica.';
    END IF;
END $$;

COMMIT;
