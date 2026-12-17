-- Migración 004: anonimización de documentos y auditoría (Fase 4)
-- Aplicar después de 003_documentos.sql. Se puede ejecutar más de una vez.

BEGIN;

-- Mapa de seudónimos por caso: dato real <-> seudónimo. Siempre CIFRADO (AES-256-GCM, ANONIMIZACION_CLAVE).
CREATE TABLE IF NOT EXISTS caso_seudonimos (
    caso_id UUID PRIMARY KEY REFERENCES casos(id) ON DELETE CASCADE,
    mapa_cifrado TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Versión anonimizada de cada documento. `entidades` y `ajustes` solo llevan posiciones, categoría y seudónimo.
CREATE TABLE IF NOT EXISTS anonimizaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    documento_id UUID NOT NULL UNIQUE REFERENCES caso_documentos(id) ON DELETE CASCADE,
    texto_anonimo TEXT NOT NULL,
    entidades JSONB NOT NULL DEFAULT '[]'::jsonb,
    ajustes JSONB NOT NULL DEFAULT '{"agregar": [], "quitar": []}'::jsonb,
    cobertura JSONB NOT NULL DEFAULT '{}'::jsonb,
    estado VARCHAR(20) NOT NULL DEFAULT 'borrador',
    version INTEGER NOT NULL DEFAULT 1,
    version_mapa INTEGER NOT NULL DEFAULT 0,
    revisado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    revisado_en TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Versión del mapa del caso con que se generó cada anonimización (migración sobre una base que ya tenía la 004).
ALTER TABLE anonimizaciones ADD COLUMN IF NOT EXISTS version_mapa INTEGER NOT NULL DEFAULT 0;

ALTER TABLE anonimizaciones DROP CONSTRAINT IF EXISTS anonimizaciones_estado_check;
ALTER TABLE anonimizaciones ADD CONSTRAINT anonimizaciones_estado_check
    CHECK (estado IN ('borrador', 'revisado'));

-- Auditoría de accesos a documentos: solo ids, acción y fecha (sin contenido ni nombres).
-- documento_id y caso_id NO llevan clave foránea: el rastro sobrevive al borrado.
CREATE TABLE IF NOT EXISTS auditoria_documentos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    documento_id UUID,
    caso_id UUID,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    accion VARCHAR(20) NOT NULL,
    version INTEGER,
    fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

-- Versión de la anonimización revisada (solo en la acción 'revisar').
ALTER TABLE auditoria_documentos ADD COLUMN IF NOT EXISTS version INTEGER;

ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion'));

CREATE INDEX IF NOT EXISTS idx_auditoria_documentos_documento ON auditoria_documentos(documento_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_documentos_caso ON auditoria_documentos(caso_id);

COMMIT;
