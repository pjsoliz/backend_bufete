-- Migración 013: la auditoría de documentos admite la acción `mover` (documento traspasado de una admisión a un caso).
-- Aplicar después de 012_revision_y_ficha.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_013.dump
--
-- Solo cambia el CHECK de auditoria_documentos.accion; sin datos nuevos ni personales.

BEGIN;

ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion', 'revision_automatica', 'mover'));

COMMIT;
