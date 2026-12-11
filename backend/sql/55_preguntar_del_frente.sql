-- ============================================================================
-- 55 · PREGUNTAR POR FRENTE, COMPARTIDO CON EL EQUIPO (docs/visor/91 §4)
-- ============================================================================
--
-- Preguntar (el buscador del visor) guarda por frente cuatro cosas que hasta hoy vivían en el navegador de cada uno:
-- el ESTÁNDAR de parámetros (el Excel del dueño), los SINÓNIMOS de obra («placas» = Muros), las frases APRENDIDAS
-- («frase → ficha») y las frases que acabaron en «no entendí». Un estándar de obra tiene que ser uno para todo el
-- equipo: estas dos tablas lo guardan en el servidor.
--
-- QUÉ HACE
--   Dos tablas nuevas. No toca ninguna otra.
--   · preguntar_del_frente: una fila por VERSIÓN de lo guardado de un frente y un tipo (estandar | sinonimos |
--     aprendidas). Una sola vigente por frente y tipo (índice único parcial), como planilla_criterios_medida (41):
--     cambiar es guardar una versión nueva; la anterior queda en el historial y se puede restaurar.
--   · preguntar_no_entendidas: una fila por frase (normalizada) y frente, con cuántas veces y cuándo.
--
-- CÓMO SE APLICA
--   A mano, como ecd_migrator, ANTES de desplegar el backend que la usa. Se puede aplicar dos veces.
--   Sin ella, GET responde «sin servidor» y guardar 503 MIGRATION_MISSING: el visor sigue guardando en el navegador,
--   como hoy.
--
-- VUELTA ATRÁS
--   El rollback normal es revertir el código (AGENTS.md 4.3). 55_preguntar_del_frente_rollback.sql se NIEGA si hay
--   algo guardado.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'PREGUNTAR_DEL_FRENTE_ROLE_GUARD: el DDL va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS preguntar_del_frente (
    id           BIGSERIAL PRIMARY KEY,
    scope_id     TEXT NOT NULL CHECK (length(scope_id) BETWEEN 1 AND 200),
    tipo         TEXT NOT NULL CHECK (tipo IN ('estandar', 'sinonimos', 'aprendidas')),
    version      INTEGER NOT NULL CHECK (version >= 1),
    contenido    JSONB,
    n            INTEGER NOT NULL DEFAULT 0 CHECK (n >= 0),
    huella       TEXT NOT NULL CHECK (length(huella) = 64),
    vigente      BOOLEAN NOT NULL DEFAULT true,
    creado_por   INTEGER REFERENCES users(id),
    creado_en    TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    retirado_por INTEGER REFERENCES users(id),
    retirado_en  TIMESTAMP WITH TIME ZONE,
    UNIQUE (scope_id, tipo, version)
);

-- Una sola versión vigente por frente y tipo.
CREATE UNIQUE INDEX IF NOT EXISTS uq_preguntar_del_frente_vigente
    ON preguntar_del_frente (scope_id, tipo) WHERE vigente;

CREATE TABLE IF NOT EXISTS preguntar_no_entendidas (
    id           BIGSERIAL PRIMARY KEY,
    scope_id     TEXT NOT NULL CHECK (length(scope_id) BETWEEN 1 AND 200),
    clave        TEXT NOT NULL CHECK (length(clave) BETWEEN 1 AND 300),
    frase        TEXT NOT NULL CHECK (length(frase) BETWEEN 1 AND 300),
    dudas        TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(dudas) <= 10),
    veces        INTEGER NOT NULL DEFAULT 1 CHECK (veces >= 1),
    ultima       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    ultimo_por   INTEGER REFERENCES users(id),
    UNIQUE (scope_id, clave)
);

-- La aplicación lee y escribe; no borra versiones (quitar = versión nueva). Las frases no entendidas sí se borran
-- (al enseñarlas o al descartarlas).
REVOKE ALL ON preguntar_del_frente FROM ecd_app;
GRANT SELECT, INSERT, UPDATE ON preguntar_del_frente TO ecd_app;
GRANT USAGE, SELECT ON SEQUENCE preguntar_del_frente_id_seq TO ecd_app;
REVOKE ALL ON preguntar_no_entendidas FROM ecd_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON preguntar_no_entendidas TO ecd_app;
GRANT USAGE, SELECT ON SEQUENCE preguntar_no_entendidas_id_seq TO ecd_app;

DO $$
BEGIN
    IF NOT has_table_privilege('ecd_app', 'preguntar_del_frente', 'INSERT')
       OR has_table_privilege('ecd_app', 'preguntar_del_frente', 'DELETE')
       OR NOT has_table_privilege('ecd_app', 'preguntar_no_entendidas', 'INSERT') THEN
        RAISE EXCEPTION 'Los permisos de ecd_app no son los esperados: no se aplica.';
    END IF;
    RAISE NOTICE 'preguntar_del_frente y preguntar_no_entendidas: listas';
END $$;

COMMIT;
