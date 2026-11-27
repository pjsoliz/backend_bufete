-- Migración 001: Módulo de Gestión de Casos Jurídicos
CREATE TABLE IF NOT EXISTS casos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    codigo_caso VARCHAR(50) UNIQUE NOT NULL,
    titulo VARCHAR(255) NOT NULL,
    descripcion TEXT,
    cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    abogado_id UUID NOT NULL REFERENCES abogados(id) ON DELETE RESTRICT,
    area_derecho_id UUID REFERENCES areas_derecho(id) ON DELETE SET NULL,
    tipo_caso_id UUID REFERENCES tipos_caso(id) ON DELETE SET NULL,
    cita_origen_id UUID REFERENCES citas(id) ON DELETE SET NULL,
    estado VARCHAR(50) NOT NULL DEFAULT 'en_evaluacion',
    etapa_procesal VARCHAR(100) NOT NULL DEFAULT 'inicio',
    prioridad VARCHAR(20) NOT NULL DEFAULT 'media',
    nurej VARCHAR(100),
    juzgado VARCHAR(255),
    fecha_inicio DATE NOT NULL DEFAULT CURRENT_DATE,
    fecha_proximo_vencimiento DATE,
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_casos_cliente ON casos(cliente_id);
CREATE INDEX IF NOT EXISTS idx_casos_abogado ON casos(abogado_id);
CREATE INDEX IF NOT EXISTS idx_casos_estado ON casos(estado);

CREATE TABLE IF NOT EXISTS caso_documentos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    nombre_archivo VARCHAR(255) NOT NULL,
    tipo_documento VARCHAR(50) NOT NULL DEFAULT 'otro',
    mime_type VARCHAR(120),
    ruta_archivo TEXT,
    texto_extraido TEXT,
    texto_anonimizado TEXT,
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_caso_documentos_caso ON caso_documentos(caso_id);

CREATE TABLE IF NOT EXISTS caso_actuaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    tipo VARCHAR(50) NOT NULL,
    titulo VARCHAR(255) NOT NULL,
    descripcion TEXT,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_caso_actuaciones_caso ON caso_actuaciones(caso_id);
