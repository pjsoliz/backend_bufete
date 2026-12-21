-- Migración 017: simplificar el modelo (basta con el área de derecho).
-- Aplicar después de 016_bloqueos.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_017.dump
--
-- El código ya no usa estos campos (se quitaron de las entidades, los DTO y las respuestas de la API):
--   citas:    tipo_caso_id, oficina_id, urgencia
--   casos:    tipo_caso_id, prioridad
--   clientes: plataforma, user_id_plataforma
-- NO se borra ninguna columna ni ningún dato: las columnas quedan SIN USO y se podrán eliminar más adelante
-- (ALTER TABLE ... DROP COLUMN) cuando se decida. Aquí solo se les quita lo que obligaba a rellenarlas
-- (NOT NULL y DEFAULT) para que las altas nuevas no tengan que enviarlas.
-- Las tablas de catálogo `tipos_caso` y `oficinas` se quedan como están (abogados.oficina_id sigue en uso).

BEGIN;

-- citas: columnas sin uso, ya sin obligación de rellenarlas.
ALTER TABLE citas ALTER COLUMN tipo_caso_id DROP NOT NULL;   -- sin uso
ALTER TABLE citas ALTER COLUMN oficina_id DROP NOT NULL;     -- sin uso
ALTER TABLE citas ALTER COLUMN urgencia DROP DEFAULT;        -- sin uso (era DEFAULT 'media')

-- casos: `prioridad` era NOT NULL DEFAULT 'media'; `tipo_caso_id` ya era NULL-able.
ALTER TABLE casos ALTER COLUMN prioridad DROP NOT NULL;      -- sin uso
ALTER TABLE casos ALTER COLUMN prioridad DROP DEFAULT;       -- sin uso (era DEFAULT 'media')

-- clientes: `plataforma` y `user_id_plataforma` ya eran NULL-ables y sin DEFAULT; no hay nada que cambiar.
-- No tenían CHECK ni índices; ninguna de estas columnas tiene CHECK que obligue a rellenarla.

COMMENT ON COLUMN citas.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN citas.oficina_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN citas.urgencia IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN casos.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN casos.prioridad IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN clientes.plataforma IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN clientes.user_id_plataforma IS 'SIN USO desde 017: se podrá eliminar.';

COMMIT;
