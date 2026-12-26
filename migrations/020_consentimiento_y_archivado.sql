-- Migración 020: consentimiento del cliente para usar IA (por caso) y archivado de clientes.
-- Aplicar después de 019_canal_whatsapp.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_020.dump
--
-- 1. casos.ia_consentimiento_en / _por: cuándo se registró la autorización del cliente y quién la registró. NULL = no hay.
--    El historial (otorgado y retirado) queda en caso_actuaciones, tipo `consentimiento_ia`.
-- 2. clientes.archivado_en: NULL = vigente. Archivar no borra nada.

BEGIN;

ALTER TABLE casos ADD COLUMN IF NOT EXISTS ia_consentimiento_en TIMESTAMP;
ALTER TABLE casos ADD COLUMN IF NOT EXISTS ia_consentimiento_por UUID REFERENCES usuarios(id) ON DELETE SET NULL;
COMMENT ON COLUMN casos.ia_consentimiento_en IS 'Cuándo se registró que el cliente autoriza usar IA en este caso; NULL = sin autorización.';
COMMENT ON COLUMN casos.ia_consentimiento_por IS 'Usuario que registró la autorización.';

ALTER TABLE clientes ADD COLUMN IF NOT EXISTS archivado_en TIMESTAMP;
COMMENT ON COLUMN clientes.archivado_en IS 'Cuándo se archivó el cliente; NULL = vigente.';

COMMIT;
