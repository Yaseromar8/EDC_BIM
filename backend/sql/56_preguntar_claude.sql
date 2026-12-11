-- ============================================================================
-- 56 · PREGUNTAR CON CLAUDE: REGISTRO DE CADA PREGUNTA E INTERRUPTOR (docs/visor/92)
-- ============================================================================
--
-- Preguntar (el buscador del visor) puede pedir ayuda a Claude cuando la gramática no entiende una frase. Cada pregunta
-- que va a Claude cuesta dinero: queda registrada (quién, qué, cuántas vueltas, tokens, costo y tiempo) y hay topes por
-- pregunta y por día. El administrador de la obra lo enciende y lo apaga por frente.
--
-- QUÉ HACE
--   Dos tablas nuevas. No toca ninguna otra.
--   · preguntar_claude: una fila por pregunta. Guarda también la conversación con Claude mientras dura (se reenvía tal
--     cual en cada vuelta: la API exige que no se edite).
--   · preguntar_claude_ajustes: una fila por frente con el interruptor (apagado por defecto), los topes y el `effort`.
--
-- CÓMO SE APLICA
--   A mano, como ecd_migrator, ANTES de desplegar el backend que la usa. Se puede aplicar dos veces.
--   Sin ella, Claude sale «apagado: falta la migración 56» y Preguntar funciona como hoy.
--
-- VUELTA ATRÁS
--   El rollback normal es revertir el código (AGENTS.md 4.3). 56_preguntar_claude_rollback.sql se NIEGA si hay algo
--   guardado.
-- ============================================================================

BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

DO $$
BEGIN
    IF current_user <> 'ecd_migrator' THEN
        RAISE EXCEPTION 'PREGUNTAR_CLAUDE_ROLE_GUARD: el DDL va como ecd_migrator, no como %', current_user;
    END IF;
END $$;

CREATE TABLE IF NOT EXISTS preguntar_claude (
    id                   BIGSERIAL PRIMARY KEY,
    scope_id             TEXT NOT NULL CHECK (length(scope_id) BETWEEN 1 AND 200),
    usuario_id           INTEGER REFERENCES users(id),
    frase                TEXT NOT NULL CHECK (length(frase) BETWEEN 1 AND 500),
    creada               TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    actualizada          TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
    estado               TEXT NOT NULL DEFAULT 'en_curso'
                         CHECK (estado IN ('en_curso', 'respondida', 'rechazada', 'cortada', 'error')),
    motivo               TEXT,
    modelo               TEXT NOT NULL,
    effort               TEXT NOT NULL,
    vueltas              INTEGER NOT NULL DEFAULT 0 CHECK (vueltas >= 0),
    tokens_entrada       INTEGER NOT NULL DEFAULT 0 CHECK (tokens_entrada >= 0),
    tokens_cache_leida   INTEGER NOT NULL DEFAULT 0 CHECK (tokens_cache_leida >= 0),
    tokens_cache_escrita INTEGER NOT NULL DEFAULT 0 CHECK (tokens_cache_escrita >= 0),
    tokens_salida        INTEGER NOT NULL DEFAULT 0 CHECK (tokens_salida >= 0),
    costo_usd            NUMERIC(10, 5) NOT NULL DEFAULT 0 CHECK (costo_usd >= 0),
    ms_claude            INTEGER NOT NULL DEFAULT 0 CHECK (ms_claude >= 0),
    ms_fichas            INTEGER NOT NULL DEFAULT 0 CHECK (ms_fichas >= 0),
    stop_reason          TEXT,
    respuesta            TEXT,
    llamadas             JSONB NOT NULL DEFAULT '[]'::jsonb,
    fichas               JSONB NOT NULL DEFAULT '[]'::jsonb,
    contexto             JSONB NOT NULL DEFAULT '{}'::jsonb,
    conversacion         JSONB NOT NULL DEFAULT '[]'::jsonb
);

-- El gasto del día y del mes por frente.
CREATE INDEX IF NOT EXISTS ix_preguntar_claude_frente_creada ON preguntar_claude (scope_id, creada);

CREATE TABLE IF NOT EXISTS preguntar_claude_ajustes (
    scope_id            TEXT PRIMARY KEY CHECK (length(scope_id) BETWEEN 1 AND 200),
    encendido           BOOLEAN NOT NULL DEFAULT false,
    effort              TEXT NOT NULL DEFAULT 'medium' CHECK (effort IN ('low', 'medium', 'high')),
    tope_pregunta_usd   NUMERIC(8, 2) NOT NULL DEFAULT 0.50 CHECK (tope_pregunta_usd > 0 AND tope_pregunta_usd <= 5),
    tope_dia_usd        NUMERIC(8, 2) NOT NULL DEFAULT 5.00 CHECK (tope_dia_usd > 0 AND tope_dia_usd <= 100),
    tope_preguntas_dia  INTEGER NOT NULL DEFAULT 100 CHECK (tope_preguntas_dia BETWEEN 1 AND 2000),
    actualizado_por     INTEGER REFERENCES users(id),
    actualizado_en      TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now()
);

-- La aplicación anota y actualiza; no borra.
REVOKE ALL ON preguntar_claude FROM ecd_app;
GRANT SELECT, INSERT, UPDATE ON preguntar_claude TO ecd_app;
GRANT USAGE, SELECT ON SEQUENCE preguntar_claude_id_seq TO ecd_app;
REVOKE ALL ON preguntar_claude_ajustes FROM ecd_app;
GRANT SELECT, INSERT, UPDATE ON preguntar_claude_ajustes TO ecd_app;

DO $$
BEGIN
    IF NOT has_table_privilege('ecd_app', 'preguntar_claude', 'INSERT')
       OR has_table_privilege('ecd_app', 'preguntar_claude', 'DELETE')
       OR NOT has_table_privilege('ecd_app', 'preguntar_claude_ajustes', 'UPDATE')
       OR has_table_privilege('ecd_app', 'preguntar_claude_ajustes', 'DELETE') THEN
        RAISE EXCEPTION 'Los permisos de ecd_app no son los esperados: no se aplica.';
    END IF;
    RAISE NOTICE 'preguntar_claude y preguntar_claude_ajustes: listas';
END $$;

COMMIT;
