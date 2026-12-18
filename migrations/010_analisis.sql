-- Migración 010: análisis del documento recibido y respuesta propuesta (Fase 8).
-- Aplicar después de 009_redaccion.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_010.dump
--
-- ia_analisis: un análisis de un documento del caso (agente `analista`) y, si se pidió, el flujo de redacción de la
-- respuesta propuesta. NO guarda el resultado del analista (vive anonimizado en ia_tareas.resultado); solo guarda las
-- citas verificadas (públicas) y el estado. Sin datos personales.

BEGIN;

CREATE TABLE IF NOT EXISTS ia_analisis (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    documento_id UUID NOT NULL REFERENCES caso_documentos(id) ON DELETE CASCADE,
    tarea_id UUID REFERENCES ia_tareas(id) ON DELETE SET NULL,
    flujo_id UUID REFERENCES ia_flujos(id) ON DELETE SET NULL,
    proponer_respuesta BOOLEAN NOT NULL DEFAULT TRUE,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_curso',
    error_codigo VARCHAR(40),
    -- Código por el que no hubo respuesta propuesta (no se pudo iniciar o el flujo falló); NULL si no hubo problema.
    respuesta_codigo VARCHAR(40),
    -- Sugerencias de respuesta (puntos clave del analista) descartadas por mencionar datos que no estaban en el documento.
    puntos_descartados SMALLINT NOT NULL DEFAULT 0,
    citas JSONB NOT NULL DEFAULT '[]'::jsonb,
    creado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_analisis ADD COLUMN IF NOT EXISTS puntos_descartados SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE ia_analisis DROP CONSTRAINT IF EXISTS ia_analisis_estado_check;
ALTER TABLE ia_analisis ADD CONSTRAINT ia_analisis_estado_check
    CHECK (estado IN ('en_curso', 'completado', 'fallido'));

CREATE INDEX IF NOT EXISTS idx_ia_analisis_documento ON ia_analisis(documento_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_analisis_caso ON ia_analisis(caso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_analisis_tarea ON ia_analisis(tarea_id);
-- Un análisis en curso por documento (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_analisis_en_curso_documento ON ia_analisis(documento_id) WHERE estado = 'en_curso';
-- Un flujo pertenece a un solo análisis: impide encadenar dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_analisis_flujo ON ia_analisis(flujo_id) WHERE flujo_id IS NOT NULL;

COMMIT;
