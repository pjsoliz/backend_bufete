-- Migración 009: agentes Redactor, Contraparte y Juez (Fase 7).
-- Aplicar después de 008_admision.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_009.dump
--
-- ia_flujos: un flujo de redacción (Redactor -> Contraparte -> Juez, hasta 2 correcciones). Solo guarda texto ANÓNIMO.
-- ia_borradores: versiones del borrador. `contenido_editado` es el texto real del abogado: vive solo en el servidor y
--   NINGUNA ruta de IA lo lee.
-- ia_tareas gana flujo_id, flujo_vuelta y contexto (entrada anónima del paso); ia_auditoria gana referencia_id.

BEGIN;

CREATE TABLE IF NOT EXISTS ia_flujos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    tipo_escrito VARCHAR(20) NOT NULL,
    documento_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    instrucciones_anonimas TEXT,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_curso',
    vuelta SMALLINT NOT NULL DEFAULT 0,
    paso_actual VARCHAR(20) NOT NULL DEFAULT 'redactor',
    tarea_actual_id UUID,
    borrador_id UUID,
    error_codigo VARCHAR(40),
    seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}',
    escenario VARCHAR(20),
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_tipo_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_tipo_check
    CHECK (tipo_escrito IN ('demanda', 'contestacion', 'memorial', 'recurso', 'otro'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_estado_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_estado_check
    CHECK (estado IN ('en_curso', 'completado', 'fallido'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_paso_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_paso_check
    CHECK (paso_actual IN ('redactor', 'contraparte', 'juez'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_vuelta_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_vuelta_check CHECK (vuelta BETWEEN 0 AND 2);

CREATE INDEX IF NOT EXISTS idx_ia_flujos_caso ON ia_flujos(caso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_flujos_usuario_estado ON ia_flujos(creado_por_usuario_id, estado);
CREATE INDEX IF NOT EXISTS idx_ia_flujos_tarea ON ia_flujos(tarea_actual_id);
-- Un solo flujo en curso por caso (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_flujos_en_curso_caso ON ia_flujos(caso_id) WHERE estado = 'en_curso';

CREATE TABLE IF NOT EXISTS ia_borradores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    flujo_id UUID NOT NULL REFERENCES ia_flujos(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    contenido_anonimo JSONB NOT NULL,
    informe_contraparte JSONB,
    evaluacion_juez JSONB,
    citas JSONB NOT NULL DEFAULT '[]'::jsonb,
    contenido_editado TEXT,
    estado VARCHAR(20) NOT NULL DEFAULT 'borrador',
    aprobado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    aprobado_en TIMESTAMPTZ,
    creado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (flujo_id, version)
);

ALTER TABLE ia_borradores DROP CONSTRAINT IF EXISTS ia_borradores_estado_check;
ALTER TABLE ia_borradores ADD CONSTRAINT ia_borradores_estado_check
    CHECK (estado IN ('borrador', 'aprobado', 'descartado'));

CREATE INDEX IF NOT EXISTS idx_ia_borradores_caso ON ia_borradores(caso_id, created_at DESC);

-- Una sola versión aprobada por flujo (también lo comprueba el servicio con el candado del flujo).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_borradores_aprobado_flujo ON ia_borradores(flujo_id) WHERE estado = 'aprobado';

COMMENT ON COLUMN ia_borradores.contenido_editado IS
    'Texto real del abogado (con datos personales). Solo en el servidor: NUNCA se envía a la IA ni se lee desde rutas de IA.';

ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS flujo_id UUID REFERENCES ia_flujos(id) ON DELETE CASCADE;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS flujo_vuelta SMALLINT;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS contexto JSONB;
-- Un paso (agente) por vuelta y flujo: impide encolar dos veces el mismo paso.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_tareas_flujo_paso
    ON ia_tareas(flujo_id, agente, flujo_vuelta) WHERE flujo_id IS NOT NULL;

ALTER TABLE ia_auditoria ADD COLUMN IF NOT EXISTS referencia_id UUID;

COMMIT;
