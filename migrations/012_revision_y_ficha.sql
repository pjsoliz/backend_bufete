-- Migración 012: revisión crítica, nuevos tipos de escrito y ficha ampliada del cliente (Fase 10).
-- Aplicar después de 011_agente.sql. Se puede ejecutar más de una vez.
-- Respaldo previo: pg_dump a C:\Users\Pedro\bufete-respaldos\<fecha>\antes_012.dump
--
-- ia_revisiones: una revisión crítica (agente `revisor_critico`: catedrático, abogado contrario y juez, más un
--   coordinador) de un borrador o de un documento revisado del caso. NO guarda el resultado (vive anonimizado en
--   ia_tareas.resultado); solo estado, ids y las citas verificadas (públicas). Sin datos personales.
-- ia_flujos.tipo_escrito: nuevos tipos (dictamen, informe_cliente, conciliacion, estrategia_probatoria); la columna
--   pasa a VARCHAR(30) porque `estrategia_probatoria` mide 21 caracteres.
-- clientes: CI y extensión, dirección, fecha de nacimiento, estado civil, ocupación y notas internas (todo opcional).
--   Son datos personales: el motor de anonimización y el escáner conocen el CI de los clientes.
-- ia_mensajes.referencia_tipo admite también `revision` (vínculo del chat con una revisión crítica).

BEGIN;

CREATE TABLE IF NOT EXISTS ia_revisiones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    borrador_id UUID REFERENCES ia_borradores(id) ON DELETE CASCADE,
    documento_id UUID REFERENCES caso_documentos(id) ON DELETE CASCADE,
    tarea_id UUID REFERENCES ia_tareas(id) ON DELETE SET NULL,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_curso',
    error_codigo VARCHAR(40),
    citas JSONB NOT NULL DEFAULT '[]'::jsonb,
    creado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_revisiones DROP CONSTRAINT IF EXISTS ia_revisiones_estado_check;
ALTER TABLE ia_revisiones ADD CONSTRAINT ia_revisiones_estado_check
    CHECK (estado IN ('en_curso', 'completado', 'fallido'));
-- Una revisión es de un borrador o de un documento, nunca de los dos ni de ninguno.
ALTER TABLE ia_revisiones DROP CONSTRAINT IF EXISTS ia_revisiones_origen_check;
ALTER TABLE ia_revisiones ADD CONSTRAINT ia_revisiones_origen_check
    CHECK ((borrador_id IS NOT NULL AND documento_id IS NULL) OR (borrador_id IS NULL AND documento_id IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_ia_revisiones_caso ON ia_revisiones(caso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_revisiones_borrador ON ia_revisiones(borrador_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_revisiones_documento ON ia_revisiones(documento_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_revisiones_tarea ON ia_revisiones(tarea_id);
-- Una revisión en curso por borrador y por documento (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_revisiones_en_curso_borrador ON ia_revisiones(borrador_id)
    WHERE estado = 'en_curso' AND borrador_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_revisiones_en_curso_documento ON ia_revisiones(documento_id)
    WHERE estado = 'en_curso' AND documento_id IS NOT NULL;

ALTER TABLE ia_flujos ALTER COLUMN tipo_escrito TYPE VARCHAR(30);
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_tipo_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_tipo_check
    CHECK (tipo_escrito IN ('demanda', 'contestacion', 'memorial', 'recurso', 'otro',
                            'dictamen', 'informe_cliente', 'conciliacion', 'estrategia_probatoria'));

ALTER TABLE clientes ADD COLUMN IF NOT EXISTS ci VARCHAR(20);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS ci_extension VARCHAR(5);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS direccion VARCHAR(255);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS fecha_nacimiento DATE;
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS estado_civil VARCHAR(20);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS ocupacion VARCHAR(100);
ALTER TABLE clientes ADD COLUMN IF NOT EXISTS notas TEXT;
ALTER TABLE clientes DROP CONSTRAINT IF EXISTS clientes_ci_extension_check;
ALTER TABLE clientes ADD CONSTRAINT clientes_ci_extension_check
    CHECK (ci_extension IS NULL OR ci_extension IN ('LP', 'CB', 'SC', 'OR', 'PT', 'CH', 'TJ', 'BE', 'PD'));
ALTER TABLE clientes DROP CONSTRAINT IF EXISTS clientes_estado_civil_check;
ALTER TABLE clientes ADD CONSTRAINT clientes_estado_civil_check
    CHECK (estado_civil IS NULL OR estado_civil IN ('soltero', 'casado', 'divorciado', 'viudo', 'union_libre'));
CREATE INDEX IF NOT EXISTS idx_clientes_ci ON clientes(ci) WHERE ci IS NOT NULL;
COMMENT ON COLUMN clientes.notas IS 'Notas internas: solo las ve el abogado responsable del cliente (y el admin).';

-- ia_mensajes: el chat también puede vincular una revisión crítica (tarjeta dentro de la conversación).
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_referencia_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_referencia_check
    CHECK (referencia_tipo IS NULL OR referencia_tipo IN ('analisis', 'flujo', 'borrador', 'admision', 'revision'));

COMMIT;
