-- Migración 023: verificación en dos pasos del administrador (Fase 12, paso 4).
-- Aplicar después de 022_eventos_cuenta.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez. Solo añade.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_023.dump
--
-- Sin fila, o con activado_en vacío (configuración a medias), la cuenta entra solo con su contraseña.

BEGIN;

CREATE TABLE IF NOT EXISTS dos_pasos (
  usuario_id       UUID PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  secreto_cifrado  TEXT NOT NULL,
  activado_en      TIMESTAMPTZ,
  ultimo_paso      BIGINT NOT NULL DEFAULT 0,
  codigos_respaldo TEXT[] NOT NULL DEFAULT '{}',
  fallos           SMALLINT NOT NULL DEFAULT 0,
  bloqueado_hasta  TIMESTAMPTZ
);
COMMENT ON COLUMN dos_pasos.secreto_cifrado IS 'Secreto TOTP cifrado (AES-256-GCM) con ANONIMIZACION_CLAVE.';
COMMENT ON COLUMN dos_pasos.ultimo_paso IS 'Último intervalo de 30 s aceptado: un código no vale dos veces.';
COMMENT ON COLUMN dos_pasos.codigos_respaldo IS 'HMAC de los códigos de un solo uso que quedan.';

COMMIT;
