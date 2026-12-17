-- Migración 006: corpus legal (Fase 5): normas y artículos con búsqueda de texto completo en español.
-- Aplicar después de 005_ia.sql. Se puede ejecutar más de una vez.
-- El texto oficial lo aporta el usuario (Gaceta Oficial de Bolivia) con scripts/importar-norma.js.

BEGIN;

CREATE TABLE IF NOT EXISTS normas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(200) NOT NULL UNIQUE,
    numero VARCHAR(50),
    fecha DATE,
    vigente BOOLEAN NOT NULL DEFAULT TRUE,
    fuente_oficial TEXT,
    -- TRUE solo en normas inventadas para pruebas: nunca se cita como ley real.
    ficticia BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS norma_articulos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    norma_id UUID NOT NULL REFERENCES normas(id) ON DELETE CASCADE,
    numero_articulo VARCHAR(20) NOT NULL,
    epigrafe VARCHAR(300),
    texto TEXT NOT NULL,
    vigente BOOLEAN NOT NULL DEFAULT TRUE,
    busqueda TSVECTOR GENERATED ALWAYS AS (
        to_tsvector('spanish', coalesce(epigrafe, '') || ' ' || texto)
    ) STORED,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT norma_articulos_unico UNIQUE (norma_id, numero_articulo)
);

CREATE INDEX IF NOT EXISTS idx_norma_articulos_busqueda ON norma_articulos USING GIN (busqueda);

COMMIT;
