-- Migración 015: etapa de origen de cada cambio de etapa (control procesal, Fase 10C).
-- Aplicar después de 014_control_procesal.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_015.dump
--
-- `etapa_anterior`: en las actuaciones `cambio_etapa`, la etapa de la que venía el caso. Permite distinguir las
-- etapas saltadas en ese avance (omitidas) de las que el caso ya había superado antes (completadas sin fechas).

BEGIN;
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS etapa_anterior VARCHAR(50);
COMMIT;
