-- Migración 007: ajustes de IA (Fase 5, revisión de seguridad).
-- Aplicar después de 006_normas.sql. Se puede ejecutar más de una vez.

BEGIN;

-- Seudónimos presentes en los textos enviados a la IA: solo esos se rehidratan en el resultado.
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}';

-- Conteo de tareas activas por usuario (límite de 3) y barrido de tareas atascadas.
CREATE INDEX IF NOT EXISTS idx_ia_tareas_usuario_estado ON ia_tareas(creado_por_usuario_id, estado);

-- Tope diario por usuario.
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_usuario_fecha ON ia_auditoria(usuario_id, fecha);

-- «ver_resultado_ia» se registra una sola vez por tarea y usuario.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_auditoria_ver_resultado
    ON ia_auditoria(tarea_id, usuario_id) WHERE resultado = 'ver_resultado_ia';

COMMIT;
