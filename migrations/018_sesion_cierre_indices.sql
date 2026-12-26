-- Migración 018: sesión revocable, fecha de cierre de casos e índice de la agenda.
-- Aplicar después de 017_simplificar_campos.sql (con `node scripts/migrar.js`). Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_018.dump
--
-- 1. usuarios.token_version: se incluye en el JWT; al cambiar la contraseña se incrementa y los tokens viejos dejan de valer.
-- 2. casos.fecha_cierre: se rellena al pasar a «cerrado» o «archivado» (y se vacía al reabrir). Se rellena hacia atrás.
-- 3. Índice citas(abogado_id, fecha) para la agenda y la comprobación de choques.
-- 4. Restos sin uso (Telegram y notificaciones): solo se marcan con COMMENT, no se borra nada.

BEGIN;

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 0;
COMMENT ON COLUMN usuarios.token_version IS 'Versión de sesión: va dentro del JWT; subirla invalida los tokens anteriores.';

ALTER TABLE casos ADD COLUMN IF NOT EXISTS fecha_cierre DATE;
COMMENT ON COLUMN casos.fecha_cierre IS 'Día (hora de Bolivia) en que el caso pasó a cerrado o archivado; NULL mientras está abierto.';

-- Relleno hacia atrás: día de la última actuación de cierre; si no existe, el de la última modificación del caso.
UPDATE casos c
   SET fecha_cierre = COALESCE(
         (SELECT ((max(a.created_at) AT TIME ZONE 'UTC') AT TIME ZONE 'America/La_Paz')::date
            FROM caso_actuaciones a
           WHERE a.caso_id = c.id AND a.tipo = 'cambio_estado'
             AND (a.titulo LIKE '%→ cerrado' OR a.titulo LIKE '%→ archivado')),
         ((c.updated_at AT TIME ZONE 'UTC') AT TIME ZONE 'America/La_Paz')::date)
 WHERE c.estado IN ('cerrado', 'archivado') AND c.fecha_cierre IS NULL;

CREATE INDEX IF NOT EXISTS idx_citas_abogado_fecha ON citas(abogado_id, fecha);

COMMENT ON COLUMN abogados.user_id_telegram IS 'SIN USO desde 018 (Telegram se descartó): se podrá eliminar.';
COMMENT ON TABLE notificaciones IS 'SIN USO desde 018 (la entidad y el módulo se eliminaron): se podrá eliminar.';

COMMIT;
