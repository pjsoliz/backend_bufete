-- Migración 005: infraestructura de IA (Fase 5): tareas asíncronas y auditoría sin contenido.
-- Aplicar después de 004_anonimizacion.sql. Se puede ejecutar más de una vez.

BEGIN;

-- Tareas de agentes de IA. `resultado` se guarda ANONIMIZADO (con seudónimos); se rehidrata solo en el servidor al responder.
CREATE TABLE IF NOT EXISTS ia_tareas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    agente VARCHAR(40) NOT NULL,
    documento_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_cola',
    prompt_version VARCHAR(20) NOT NULL,
    resultado JSONB,
    error_codigo VARCHAR(40),
    intentos INTEGER NOT NULL DEFAULT 0,
    escenario VARCHAR(20),
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_tareas DROP CONSTRAINT IF EXISTS ia_tareas_estado_check;
ALTER TABLE ia_tareas ADD CONSTRAINT ia_tareas_estado_check
    CHECK (estado IN ('en_cola', 'procesando', 'completada', 'fallida'));

CREATE INDEX IF NOT EXISTS idx_ia_tareas_cola ON ia_tareas(estado, created_at);
CREATE INDEX IF NOT EXISTS idx_ia_tareas_caso ON ia_tareas(caso_id, created_at DESC);

-- Auditoría de IA: solo ids, agente, versión, huella (SHA-256) y cifras. NUNCA contenido ni datos personales.
-- tarea_id y caso_id NO llevan clave foránea: el rastro sobrevive al borrado.
CREATE TABLE IF NOT EXISTS ia_auditoria (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tarea_id UUID,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    caso_id UUID,
    agente VARCHAR(40) NOT NULL,
    proveedor VARCHAR(40) NOT NULL,
    modelo VARCHAR(80),
    prompt_version VARCHAR(20),
    huella_prompt VARCHAR(64),
    tokens_entrada INTEGER NOT NULL DEFAULT 0,
    tokens_salida INTEGER NOT NULL DEFAULT 0,
    duracion_ms INTEGER NOT NULL DEFAULT 0,
    resultado VARCHAR(40) NOT NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ia_auditoria_fecha ON ia_auditoria(fecha);
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_caso ON ia_auditoria(caso_id);
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_tarea ON ia_auditoria(tarea_id);

COMMIT;
