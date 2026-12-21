-- Migración 016: bloqueos de horario del abogado (agenda).
-- Aplicar después de 015_etapa_anterior.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_016.dump
--
-- Un bloqueo cubre de fecha_inicio a fecha_fin (ambas incluidas). Sin horas: todo el día en cada día del rango.
-- Con horas: de hora_inicio (incluida) a hora_fin (excluida), en cada día del rango.

BEGIN;

CREATE TABLE IF NOT EXISTS bloqueos_horario (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    abogado_id UUID NOT NULL REFERENCES abogados(id) ON DELETE CASCADE,
    fecha_inicio DATE NOT NULL,
    fecha_fin DATE NOT NULL,
    hora_inicio TIME,
    hora_fin TIME,
    motivo VARCHAR(120),
    creado_por_usuario_id UUID,
    created_at TIMESTAMP NOT NULL DEFAULT NOW(),
    CONSTRAINT bloqueos_horario_fechas_check CHECK (fecha_fin >= fecha_inicio),
    CONSTRAINT bloqueos_horario_horas_check CHECK (
        (hora_inicio IS NULL AND hora_fin IS NULL)
        OR (hora_inicio IS NOT NULL AND hora_fin IS NOT NULL AND hora_fin > hora_inicio)
    )
);

CREATE INDEX IF NOT EXISTS idx_bloqueos_horario_abogado_fechas
    ON bloqueos_horario (abogado_id, fecha_inicio, fecha_fin);

COMMIT;
