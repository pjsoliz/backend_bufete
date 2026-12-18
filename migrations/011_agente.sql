-- Migración 011: módulo Agente (Fase 9): chat con especialista, citas ligadas a un caso y revisión automática.
-- Aplicar después de 010_analisis.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_011.dump
--
-- ia_conversaciones / ia_mensajes: hilo de chat del abogado con un agente. Solo guardan texto ANÓNIMO: del abogado se
--   guarda únicamente `texto_anonimo` (el original no se guarda). `titulo` vive solo en el servidor y nunca va a la IA.
-- ia_tareas: `caso_id` admite NULL (una consulta general no tiene caso) y gana `conversacion_id`.
-- citas.caso_id: la cita queda ligada a un caso (cuando nace de una admisión).
-- anonimizaciones.revision_automatica: el documento se revisó solo, sin riesgos residuales (Fase 9, anonimización
--   automática al subir). Cualquier cambio del documento o del mapa la apaga.

BEGIN;

CREATE TABLE IF NOT EXISTS ia_conversaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    abogado_id UUID NOT NULL REFERENCES abogados(id) ON DELETE CASCADE,
    caso_id UUID REFERENCES casos(id) ON DELETE CASCADE,
    titulo VARCHAR(120) NOT NULL,
    especialidad VARCHAR(30),
    seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}',
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ia_conv_abogado ON ia_conversaciones(abogado_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_conv_caso ON ia_conversaciones(caso_id);

CREATE TABLE IF NOT EXISTS ia_mensajes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversacion_id UUID NOT NULL REFERENCES ia_conversaciones(id) ON DELETE CASCADE,
    rol VARCHAR(12) NOT NULL,
    texto_anonimo TEXT,
    contenido JSONB,
    citas JSONB,
    especialidad VARCHAR(30),
    estado VARCHAR(12) NOT NULL DEFAULT 'listo',
    error_codigo VARCHAR(40),
    tarea_id UUID REFERENCES ia_tareas(id) ON DELETE SET NULL,
    referencia_tipo VARCHAR(12),
    referencia_id UUID,
    creado_por_usuario_id UUID,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_rol_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_rol_check CHECK (rol IN ('abogado', 'asistente', 'accion'));
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_estado_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_estado_check CHECK (estado IN ('listo', 'procesando', 'fallido'));
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_referencia_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_referencia_check
    CHECK (referencia_tipo IS NULL OR referencia_tipo IN ('analisis', 'flujo', 'borrador', 'admision'));

CREATE INDEX IF NOT EXISTS idx_ia_mensajes_conv ON ia_mensajes(conversacion_id, created_at);
-- Un mensaje en proceso por conversación (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_mensajes_procesando ON ia_mensajes(conversacion_id) WHERE estado = 'procesando';

ALTER TABLE ia_tareas ALTER COLUMN caso_id DROP NOT NULL;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS conversacion_id UUID REFERENCES ia_conversaciones(id) ON DELETE CASCADE;
ALTER TABLE ia_tareas DROP CONSTRAINT IF EXISTS ia_tareas_caso_o_conversacion_check;
ALTER TABLE ia_tareas ADD CONSTRAINT ia_tareas_caso_o_conversacion_check
    CHECK (caso_id IS NOT NULL OR conversacion_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ia_tareas_conversacion ON ia_tareas(conversacion_id);

ALTER TABLE citas ADD COLUMN IF NOT EXISTS caso_id UUID REFERENCES casos(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_citas_caso ON citas(caso_id);

ALTER TABLE anonimizaciones ADD COLUMN IF NOT EXISTS revision_automatica BOOLEAN NOT NULL DEFAULT FALSE;
-- caso_documentos.error_anonimizacion: nombre del error si la anonimización automática al subir falló (visible al abogado).
ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS error_anonimizacion VARCHAR(60);
ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion', 'revision_automatica'));

COMMIT;
