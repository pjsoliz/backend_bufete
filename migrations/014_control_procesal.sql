-- Migración 014: control procesal (Fase 10C).
-- Aplicar después de 013_auditoria_mover.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_014.dump
--
-- 1. Nuevas etapas procesales: demanda -> demanda_presentada, prueba y alegatos -> audiencia_complementaria,
--    resolucion -> sentencia. Las demás claves se conservan. No hay CHECK sobre la columna (la lista vive en
--    src/modules/casos/etapas.ts).
-- 2. caso_actuaciones: ambito (juzgado | despacho), fecha del acto y etapa del caso en ese momento.

BEGIN;

UPDATE casos SET etapa_procesal = CASE etapa_procesal
    WHEN 'demanda' THEN 'demanda_presentada'
    WHEN 'prueba' THEN 'audiencia_complementaria'
    WHEN 'alegatos' THEN 'audiencia_complementaria'
    WHEN 'resolucion' THEN 'sentencia'
    ELSE etapa_procesal END
WHERE etapa_procesal IN ('demanda', 'prueba', 'alegatos', 'resolucion');

ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS ambito VARCHAR(20) NOT NULL DEFAULT 'despacho';
ALTER TABLE caso_actuaciones DROP CONSTRAINT IF EXISTS caso_actuaciones_ambito_check;
ALTER TABLE caso_actuaciones ADD CONSTRAINT caso_actuaciones_ambito_check CHECK (ambito IN ('juzgado', 'despacho'));
-- Fecha del acto; si es NULL se usa la de created_at en hora de Bolivia.
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS fecha DATE;
-- Etapa del caso en el momento del acto.
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS etapa VARCHAR(50);

-- Actuaciones existentes: etapa actual del caso; los cambios de estado cuentan como actos del juzgado.
-- Solo filas sin etapa (aún sin migrar): así una segunda ejecución no pisa cambios posteriores.
UPDATE caso_actuaciones a SET etapa = c.etapa_procesal,
    ambito = CASE WHEN a.tipo = 'cambio_estado' THEN 'juzgado' ELSE a.ambito END
FROM casos c WHERE c.id = a.caso_id AND a.etapa IS NULL;

COMMIT;
