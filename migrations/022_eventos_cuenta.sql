-- Migración 022: registro de lo que cada cuenta hace con sus propios datos (Fase 12, paso 3).
-- Aplicar después de 021_suscripciones.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez. Solo añade.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_022.dump
--
-- eventos_cuenta: exportaciones y borrados definitivos. Guarda recuentos, nunca nombres ni contenido.

BEGIN;

CREATE TABLE IF NOT EXISTS eventos_cuenta (
  id         UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  accion     VARCHAR(30) NOT NULL CHECK (accion IN ('exportar_datos', 'borrar_datos')),
  recuento   JSONB NOT NULL DEFAULT '{}'::jsonb,
  fecha      TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS ix_eventos_cuenta_usuario ON eventos_cuenta (usuario_id, fecha DESC);
COMMENT ON COLUMN eventos_cuenta.recuento IS 'Cuántos clientes, casos, citas y documentos. Sin nombres ni contenido.';

COMMIT;
