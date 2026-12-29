-- Migración 024: avisos de vencimiento por correo y aceptación de los textos legales (Fase 12, paso 5).
-- Aplicar después de 023_dos_pasos.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez. Solo añade.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_024.dump
--
-- avisos_vencimiento: una fila por correo enviado. Al renovar cambia vence_el y empieza una serie nueva.
-- aceptaciones_legales: qué versión aceptó cada cuenta y la huella del texto exacto que vio.

BEGIN;

CREATE TABLE IF NOT EXISTS avisos_vencimiento (
  usuario_id UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  vence_el   DATE NOT NULL,
  hito       VARCHAR(10) NOT NULL CHECK (hito IN ('7', '3', '1', 'vencida', 'lectura')),
  enviado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (usuario_id, vence_el, hito)
);

CREATE TABLE IF NOT EXISTS aceptaciones_legales (
  usuario_id  UUID NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  version     DATE NOT NULL,
  huella      CHAR(64) NOT NULL,
  aceptado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (usuario_id, version, huella)
);
COMMENT ON COLUMN aceptaciones_legales.version IS 'Fecha de vigencia de los textos (LEGAL_VIGENTE_DESDE).';
COMMENT ON COLUMN aceptaciones_legales.huella IS 'SHA-256 de los términos y la política de privacidad tal como se mostraron.';

COMMIT;
