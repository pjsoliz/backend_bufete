-- Migración 003: documentos del caso (Fase 3)
-- Aplicar después de 001_casos.sql. Se puede ejecutar más de una vez.

BEGIN;

ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS tamano_bytes INTEGER;
ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS hash_sha256 VARCHAR(64);
ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS caracteres INTEGER;
ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS estado_texto VARCHAR(20) NOT NULL DEFAULT 'pendiente';

ALTER TABLE caso_documentos DROP CONSTRAINT IF EXISTS caso_documentos_estado_texto_check;
ALTER TABLE caso_documentos ADD CONSTRAINT caso_documentos_estado_texto_check
    CHECK (estado_texto IN ('pendiente', 'extraido', 'sin_texto', 'error'));

-- El mismo archivo no se sube dos veces al mismo caso (los NULL de filas antiguas no chocan).
CREATE UNIQUE INDEX IF NOT EXISTS uq_caso_documentos_caso_hash ON caso_documentos(caso_id, hash_sha256);

COMMIT;
