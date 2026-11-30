-- ============================================================================
-- 54 · CONJUNTOS DE MODELOS POR FRENTE (docs/visor/78)
-- ============================================================================
--
-- El dueño (29-nov-2026), con los 14 NWC del hospital cargados a la vez: «se ve lenta la navegación, así no podré
-- auditar». Medido (docs/visor/77): con 13 modelos la imagen completa tarda 0,2–3,8 s tras cada movimiento; con 4,
-- ~0,08 s y estable. Lo estándar (ACC, Tandem) es no cargar la federación entera: conjuntos de modelos por disciplina
-- y un conjunto por defecto del frente. Esta tabla los guarda, compartidos por el equipo de la obra.
--
-- QUÉ HACE
--   Una tabla nueva. No toca ninguna otra. Un conjunto es un nombre y la lista de modelos del frente (los `model_id`
--   de model_config, estables al actualizar la versión de un modelo). Uno por frente puede ser el «por defecto».
--
-- CÓMO SE APLICA
--   A mano, como ecd_migrator, ANTES de desplegar el backend que la usa. Se puede aplicar dos veces.
--   Sin ella, GET de conjuntos responde una lista vacía y guardar responde 503 MIGRATION_MISSING: el visor sigue
--   cargando todos los modelos, como hoy.
--
-- VUELTA ATRÁS
--   El rollback normal es revertir el código (AGENTS.md 4.3). 54_conjuntos_de_modelos_rollback.sql se NIEGA si hay
--   algún conjunto guardado.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'CONJUNTOS_DE_MODELOS_ROLE_GUARD: el DDL va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS conjuntos_de_modelos (
    id              BIGSERIAL PRIMARY KEY,
    scope_id        TEXT NOT NULL CHECK (length(scope_id) BETWEEN 1 AND 200),
    nombre          TEXT NOT NULL CHECK (length(btrim(nombre)) BETWEEN 1 AND 80),
    modelos         TEXT[] NOT NULL DEFAULT '{}' CHECK (cardinality(modelos) <= 500),
    por_defecto     BOOLEAN NOT NULL DEFAULT false,
    creado_por      INTEGER REFERENCES users(id),
    creado_en       TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    actualizado_por INTEGER REFERENCES users(id),
    actualizado_en  TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    UNIQUE (scope_id, nombre)
);

-- Un solo conjunto por defecto por frente.
CREATE UNIQUE INDEX IF NOT EXISTS uq_conjunto_por_defecto
    ON conjuntos_de_modelos (scope_id) WHERE por_defecto;

-- La aplicación lee, crea, cambia y borra conjuntos (no son datos de obra: son preferencias de trabajo del equipo).
REVOKE ALL ON conjuntos_de_modelos FROM ecd_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON conjuntos_de_modelos TO ecd_app;
GRANT USAGE, SELECT ON SEQUENCE conjuntos_de_modelos_id_seq TO ecd_app;

DO $$
BEGIN
    IF NOT has_table_privilege('ecd_app', 'conjuntos_de_modelos', 'SELECT')
       OR NOT has_table_privilege('ecd_app', 'conjuntos_de_modelos', 'INSERT') THEN
        RAISE EXCEPTION 'ecd_app no puede leer o crear conjuntos: no se aplica.';
    END IF;
    RAISE NOTICE 'conjuntos_de_modelos: lista';
END $$;

COMMIT;
