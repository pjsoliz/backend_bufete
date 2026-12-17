-- Migración 008: agente de admisión (Fase 6).
-- Aplicar después de 007_ia_ajustes.sql. Se puede ejecutar más de una vez.
-- Una admisión es un caso con estado 'admision' y sin cliente (código provisional ADM-<8 hex>). Al confirmarla
-- recibe cliente, código definitivo CASO-AAAA-NNNN y su estado inicial normal.
-- La auditoría de la admisión (ver_propuesta_admision, confirmar_admision) va en ia_auditoria.resultado
-- (VARCHAR(40), sin CHECK): no hace falta tocar ninguna restricción.

BEGIN;

ALTER TABLE casos ALTER COLUMN cliente_id DROP NOT NULL;

ALTER TABLE casos DROP CONSTRAINT IF EXISTS casos_cliente_o_admision_check;
ALTER TABLE casos ADD CONSTRAINT casos_cliente_o_admision_check
    CHECK (cliente_id IS NOT NULL OR estado = 'admision');

COMMIT;
