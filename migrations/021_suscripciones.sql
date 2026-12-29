-- Migración 021: planes, suscripciones y pagos (Fase 12, paso 2).
-- Aplicar después de 020_consentimiento_y_archivado.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_021.dump
--
-- 1. planes: precio mensual en bolivianos y cupo mensual de tokens de IA. No se borran: se desactivan.
-- 2. suscripciones: una por cuenta de abogado. vence_el es el último día cubierto (fecha de Bolivia).
-- 3. pagos_suscripcion: registro contable. No se borra: se anula. Conserva el nombre de la cuenta y del plan aunque cambien.
-- 4. Los abogados que ya existen reciben 30 días de prueba para que nadie se quede sin IA al aplicar la migración.

BEGIN;

CREATE TABLE IF NOT EXISTS planes (
  id             UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  nombre         VARCHAR(60) NOT NULL,
  precio_mensual NUMERIC(10,2) NOT NULL CHECK (precio_mensual >= 0),
  tokens_mes     INTEGER NOT NULL CHECK (tokens_mes >= 0),
  activo         BOOLEAN NOT NULL DEFAULT TRUE,
  created_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at     TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS ux_planes_nombre ON planes (lower(nombre));
COMMENT ON COLUMN planes.precio_mensual IS 'Precio por mes en bolivianos.';
COMMENT ON COLUMN planes.tokens_mes IS 'Tokens de IA (entrada + salida) incluidos por mes calendario de Bolivia.';

CREATE TABLE IF NOT EXISTS suscripciones (
  usuario_id UUID PRIMARY KEY REFERENCES usuarios(id) ON DELETE CASCADE,
  plan_id    UUID NOT NULL REFERENCES planes(id) ON DELETE RESTRICT,
  en_prueba  BOOLEAN NOT NULL DEFAULT TRUE,
  vence_el   DATE NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_suscripciones_vence ON suscripciones (vence_el);
CREATE INDEX IF NOT EXISTS idx_suscripciones_plan ON suscripciones (plan_id);
COMMENT ON COLUMN suscripciones.vence_el IS 'Último día cubierto, incluido.';

CREATE TABLE IF NOT EXISTS pagos_suscripcion (
  id                 UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  usuario_id         UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  cuenta_nombre      VARCHAR(255) NOT NULL,
  plan_id            UUID NOT NULL REFERENCES planes(id) ON DELETE RESTRICT,
  plan_nombre        VARCHAR(60) NOT NULL,
  meses              SMALLINT NOT NULL CHECK (meses BETWEEN 1 AND 24),
  monto              NUMERIC(10,2) NOT NULL CHECK (monto >= 0),
  metodo             VARCHAR(20) NOT NULL CHECK (metodo IN ('qr', 'transferencia', 'efectivo', 'otro')),
  referencia         VARCHAR(120),
  pagado_el          DATE NOT NULL,
  cubre_desde        DATE NOT NULL,
  cubre_hasta        DATE NOT NULL CHECK (cubre_hasta >= cubre_desde),
  anterior_plan_id   UUID REFERENCES planes(id) ON DELETE RESTRICT,
  anterior_en_prueba BOOLEAN,
  anterior_vence_el  DATE,
  registrado_por     UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  anulado_en         TIMESTAMP,
  anulado_por        UUID REFERENCES usuarios(id) ON DELETE SET NULL,
  anulado_motivo     VARCHAR(200),
  created_at         TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_pagos_usuario ON pagos_suscripcion (usuario_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_pagos_fecha ON pagos_suscripcion (pagado_el);
COMMENT ON COLUMN pagos_suscripcion.anterior_vence_el IS 'Estado de la suscripción antes del pago (anterior_*), para deshacerlo al anular. NULL = no tenía.';

-- Planes de partida: nombre, precio y cupo se cambian desde la web.
INSERT INTO planes (nombre, precio_mensual, tokens_mes)
SELECT * FROM (VALUES ('Básico', 150.00, 300000), ('Profesional', 300.00, 1000000)) AS p(nombre, precio, tokens)
 WHERE NOT EXISTS (SELECT 1 FROM planes);

INSERT INTO suscripciones (usuario_id, plan_id, en_prueba, vence_el)
SELECT u.id, (SELECT id FROM planes WHERE activo ORDER BY precio_mensual DESC LIMIT 1), TRUE,
       (now() AT TIME ZONE 'America/La_Paz')::date + 30
  FROM usuarios u WHERE u.rol = 'abogado' AND EXISTS (SELECT 1 FROM planes WHERE activo)
ON CONFLICT (usuario_id) DO NOTHING;

COMMIT;
