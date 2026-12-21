-- ============================================
-- SCRIPT DE CREACIÓN DE BASE DE DATOS
-- Bufete Genesis Integrales
-- ============================================

-- Crear la base de datos (ejecutar como superusuario)
-- CREATE DATABASE bufete_genesis;

-- Extensión para UUID
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- ============================================
-- TABLAS
-- ============================================

-- 1. Tabla de Oficinas
CREATE TABLE oficinas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(100) NOT NULL,
    direccion TEXT,
    telefono VARCHAR(20),
    activo BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 2. Tabla de Áreas de Derecho
CREATE TABLE areas_derecho (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(50) NOT NULL,
    descripcion TEXT,
    color VARCHAR(20),
    activo BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 3. Tabla de Tipos de Caso
CREATE TABLE tipos_caso (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    area_derecho_id UUID NOT NULL REFERENCES areas_derecho(id) ON DELETE CASCADE,
    nombre VARCHAR(100) NOT NULL,
    descripcion TEXT,
    activo BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. Tabla de Tipos de Cita
CREATE TABLE tipos_cita (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(100) NOT NULL,
    descripcion TEXT,
    duracion_estimada_minutos INTEGER,
    activo BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 5. Tabla de Abogados
CREATE TABLE abogados (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre VARCHAR(255) NOT NULL,
    especialidad VARCHAR(50),
    email VARCHAR(255),
    telefono VARCHAR(20),
    oficina_id UUID REFERENCES oficinas(id) ON DELETE SET NULL,
    plataforma_notificacion VARCHAR(20),
    user_id_telegram VARCHAR(100),
    numero_whatsapp VARCHAR(20),
    recibir_notificaciones BOOLEAN DEFAULT TRUE,
    activo BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 6. Tabla de Clientes
CREATE TABLE clientes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre_completo VARCHAR(255) NOT NULL,
    telefono VARCHAR(20),
    email VARCHAR(255),
    plataforma VARCHAR(20),
    user_id_plataforma VARCHAR(100),
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 7. Tabla de Usuarios (para login del panel)
CREATE TABLE usuarios (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre_completo VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    rol VARCHAR(20) DEFAULT 'abogado' CONSTRAINT usuarios_rol_check CHECK (rol IN ('admin', 'abogado')),
    activo BOOLEAN DEFAULT TRUE,
    ultimo_acceso TIMESTAMP,
    reset_password_token VARCHAR(255),
    reset_password_expires TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 8. Tabla de Citas (PRINCIPAL)
CREATE TABLE citas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    cliente_id UUID NOT NULL REFERENCES clientes(id) ON DELETE CASCADE,
    abogado_id UUID NOT NULL REFERENCES abogados(id) ON DELETE CASCADE,
    area_derecho_id UUID NOT NULL REFERENCES areas_derecho(id) ON DELETE CASCADE,
    tipo_caso_id UUID NOT NULL REFERENCES tipos_caso(id) ON DELETE CASCADE,
    tipo_cita_id UUID NOT NULL REFERENCES tipos_cita(id) ON DELETE CASCADE,
    oficina_id UUID NOT NULL REFERENCES oficinas(id) ON DELETE CASCADE,
    fecha DATE NOT NULL,
    hora TIME NOT NULL,
    descripcion TEXT,
    notas_adicionales TEXT,
    estado VARCHAR(50) DEFAULT 'pendiente',
    urgencia VARCHAR(20) DEFAULT 'media',
    origen VARCHAR(50) NOT NULL,
    telefono_contacto VARCHAR(20),
    recordatorio_enviado BOOLEAN DEFAULT FALSE,
    fecha_recordatorio_enviado TIMESTAMP,
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    cancelada_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    motivo_cancelacion TEXT,
    fecha_cancelacion TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 9. Tabla de Notificaciones
CREATE TABLE notificaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tipo VARCHAR(50) NOT NULL,
    destinatario_tipo VARCHAR(20) NOT NULL,
    destinatario_id UUID NOT NULL,
    cita_id UUID REFERENCES citas(id) ON DELETE CASCADE,
    plataforma VARCHAR(20) NOT NULL,
    mensaje TEXT NOT NULL,
    estado VARCHAR(20) DEFAULT 'pendiente',
    error_mensaje TEXT,
    enviado_at TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Propiedad de datos por abogado (ver migrations/002_propiedad_abogado.sql)
ALTER TABLE abogados ADD COLUMN usuario_id UUID UNIQUE REFERENCES usuarios(id) ON DELETE SET NULL;
ALTER TABLE clientes ADD COLUMN abogado_id UUID REFERENCES abogados(id) ON DELETE SET NULL;
CREATE INDEX idx_clientes_abogado ON clientes(abogado_id);

-- Casos y documentos del caso: ver migrations/001_casos.sql y migrations/003_documentos.sql
-- (003 añade a caso_documentos: tamano_bytes, hash_sha256, caracteres, estado_texto
--  con CHECK pendiente|extraido|sin_texto|error, e índice único (caso_id, hash_sha256)).

-- Anonimización y auditoría de documentos: ver migrations/004_anonimizacion.sql
-- Mapa de seudónimos por caso: dato real <-> seudónimo. Siempre CIFRADO (AES-256-GCM, ANONIMIZACION_CLAVE).
CREATE TABLE IF NOT EXISTS caso_seudonimos (
    caso_id UUID PRIMARY KEY REFERENCES casos(id) ON DELETE CASCADE,
    mapa_cifrado TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- Versión anonimizada de cada documento. `entidades` y `ajustes` solo llevan posiciones, categoría y seudónimo.
CREATE TABLE IF NOT EXISTS anonimizaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    documento_id UUID NOT NULL UNIQUE REFERENCES caso_documentos(id) ON DELETE CASCADE,
    texto_anonimo TEXT NOT NULL,
    entidades JSONB NOT NULL DEFAULT '[]'::jsonb,
    ajustes JSONB NOT NULL DEFAULT '{"agregar": [], "quitar": []}'::jsonb,
    cobertura JSONB NOT NULL DEFAULT '{}'::jsonb,
    estado VARCHAR(20) NOT NULL DEFAULT 'borrador',
    version INTEGER NOT NULL DEFAULT 1,
    version_mapa INTEGER NOT NULL DEFAULT 0,
    revisado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    revisado_en TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE anonimizaciones DROP CONSTRAINT IF EXISTS anonimizaciones_estado_check;
ALTER TABLE anonimizaciones ADD CONSTRAINT anonimizaciones_estado_check
    CHECK (estado IN ('borrador', 'revisado'));

-- Auditoría de accesos a documentos: solo ids, acción y fecha (sin contenido ni nombres).
-- documento_id y caso_id NO llevan clave foránea: el rastro sobrevive al borrado.
CREATE TABLE IF NOT EXISTS auditoria_documentos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    documento_id UUID,
    caso_id UUID,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    accion VARCHAR(20) NOT NULL,
    version INTEGER,
    fecha TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion'));

CREATE INDEX IF NOT EXISTS idx_auditoria_documentos_documento ON auditoria_documentos(documento_id);
CREATE INDEX IF NOT EXISTS idx_auditoria_documentos_caso ON auditoria_documentos(caso_id);

-- IA y corpus legal: ver migrations/005_ia.sql, 006_normas.sql y 007_ia_ajustes.sql
-- Tareas de agentes de IA. `resultado` se guarda ANONIMIZADO (con seudónimos); se rehidrata solo en el servidor al responder.
CREATE TABLE IF NOT EXISTS ia_tareas (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    agente VARCHAR(40) NOT NULL,
    documento_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_cola',
    prompt_version VARCHAR(20) NOT NULL,
    resultado JSONB,
    error_codigo VARCHAR(40),
    intentos INTEGER NOT NULL DEFAULT 0,
    escenario VARCHAR(20),
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_tareas DROP CONSTRAINT IF EXISTS ia_tareas_estado_check;
ALTER TABLE ia_tareas ADD CONSTRAINT ia_tareas_estado_check
    CHECK (estado IN ('en_cola', 'procesando', 'completada', 'fallida'));

CREATE INDEX IF NOT EXISTS idx_ia_tareas_cola ON ia_tareas(estado, created_at);
CREATE INDEX IF NOT EXISTS idx_ia_tareas_caso ON ia_tareas(caso_id, created_at DESC);

-- Auditoría de IA: solo ids, agente, versión, huella (SHA-256) y cifras. NUNCA contenido ni datos personales.
-- tarea_id y caso_id NO llevan clave foránea: el rastro sobrevive al borrado.
CREATE TABLE IF NOT EXISTS ia_auditoria (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    tarea_id UUID,
    usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    caso_id UUID,
    agente VARCHAR(40) NOT NULL,
    proveedor VARCHAR(40) NOT NULL,
    modelo VARCHAR(80),
    prompt_version VARCHAR(20),
    huella_prompt VARCHAR(64),
    tokens_entrada INTEGER NOT NULL DEFAULT 0,
    tokens_salida INTEGER NOT NULL DEFAULT 0,
    duracion_ms INTEGER NOT NULL DEFAULT 0,
    resultado VARCHAR(40) NOT NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_ia_auditoria_fecha ON ia_auditoria(fecha);
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_caso ON ia_auditoria(caso_id);
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_tarea ON ia_auditoria(tarea_id);

-- Ajustes de IA: ver migrations/007_ia_ajustes.sql
-- Seudónimos presentes en los textos enviados a la IA: solo esos se rehidratan en el resultado.
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}';
-- Conteo de tareas activas por usuario (límite de 3) y barrido de tareas atascadas.
CREATE INDEX IF NOT EXISTS idx_ia_tareas_usuario_estado ON ia_tareas(creado_por_usuario_id, estado);
-- Tope diario por usuario.
CREATE INDEX IF NOT EXISTS idx_ia_auditoria_usuario_fecha ON ia_auditoria(usuario_id, fecha);
-- «ver_resultado_ia» se registra una sola vez por tarea y usuario.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_auditoria_ver_resultado
    ON ia_auditoria(tarea_id, usuario_id) WHERE resultado = 'ver_resultado_ia';

-- Admisión: ver migrations/008_admision.sql
-- Un caso con estado 'admision' no tiene cliente (código provisional ADM-<8 hex>) hasta que se confirma.
ALTER TABLE casos ALTER COLUMN cliente_id DROP NOT NULL;
ALTER TABLE casos DROP CONSTRAINT IF EXISTS casos_cliente_o_admision_check;
ALTER TABLE casos ADD CONSTRAINT casos_cliente_o_admision_check
    CHECK (cliente_id IS NOT NULL OR estado = 'admision');

-- Redacción con IA: ver migrations/009_redaccion.sql
CREATE TABLE IF NOT EXISTS ia_flujos (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    tipo_escrito VARCHAR(20) NOT NULL,
    documento_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
    instrucciones_anonimas TEXT,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_curso',
    vuelta SMALLINT NOT NULL DEFAULT 0,
    paso_actual VARCHAR(20) NOT NULL DEFAULT 'redactor',
    tarea_actual_id UUID,
    borrador_id UUID,
    error_codigo VARCHAR(40),
    seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}',
    escenario VARCHAR(20),
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_tipo_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_tipo_check
    CHECK (tipo_escrito IN ('demanda', 'contestacion', 'memorial', 'recurso', 'otro'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_estado_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_estado_check
    CHECK (estado IN ('en_curso', 'completado', 'fallido'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_paso_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_paso_check
    CHECK (paso_actual IN ('redactor', 'contraparte', 'juez'));
ALTER TABLE ia_flujos DROP CONSTRAINT IF EXISTS ia_flujos_vuelta_check;
ALTER TABLE ia_flujos ADD CONSTRAINT ia_flujos_vuelta_check CHECK (vuelta BETWEEN 0 AND 2);

CREATE INDEX IF NOT EXISTS idx_ia_flujos_caso ON ia_flujos(caso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_flujos_usuario_estado ON ia_flujos(creado_por_usuario_id, estado);
CREATE INDEX IF NOT EXISTS idx_ia_flujos_tarea ON ia_flujos(tarea_actual_id);
-- Un solo flujo en curso por caso (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_flujos_en_curso_caso ON ia_flujos(caso_id) WHERE estado = 'en_curso';

CREATE TABLE IF NOT EXISTS ia_borradores (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    flujo_id UUID NOT NULL REFERENCES ia_flujos(id) ON DELETE CASCADE,
    version INTEGER NOT NULL,
    contenido_anonimo JSONB NOT NULL,
    informe_contraparte JSONB,
    evaluacion_juez JSONB,
    citas JSONB NOT NULL DEFAULT '[]'::jsonb,
    contenido_editado TEXT,
    estado VARCHAR(20) NOT NULL DEFAULT 'borrador',
    aprobado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    aprobado_en TIMESTAMPTZ,
    creado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (flujo_id, version)
);

ALTER TABLE ia_borradores DROP CONSTRAINT IF EXISTS ia_borradores_estado_check;
ALTER TABLE ia_borradores ADD CONSTRAINT ia_borradores_estado_check
    CHECK (estado IN ('borrador', 'aprobado', 'descartado'));

CREATE INDEX IF NOT EXISTS idx_ia_borradores_caso ON ia_borradores(caso_id, created_at DESC);

-- Una sola versión aprobada por flujo (también lo comprueba el servicio con el candado del flujo).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_borradores_aprobado_flujo ON ia_borradores(flujo_id) WHERE estado = 'aprobado';

COMMENT ON COLUMN ia_borradores.contenido_editado IS
    'Texto real del abogado (con datos personales). Solo en el servidor: NUNCA se envía a la IA ni se lee desde rutas de IA.';

ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS flujo_id UUID REFERENCES ia_flujos(id) ON DELETE CASCADE;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS flujo_vuelta SMALLINT;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS contexto JSONB;
-- Un paso (agente) por vuelta y flujo: impide encolar dos veces el mismo paso.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_tareas_flujo_paso
    ON ia_tareas(flujo_id, agente, flujo_vuelta) WHERE flujo_id IS NOT NULL;

ALTER TABLE ia_auditoria ADD COLUMN IF NOT EXISTS referencia_id UUID;

-- Análisis del documento recibido (Fase 8): ver migrations/010_analisis.sql
CREATE TABLE IF NOT EXISTS ia_analisis (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    caso_id UUID NOT NULL REFERENCES casos(id) ON DELETE CASCADE,
    documento_id UUID NOT NULL REFERENCES caso_documentos(id) ON DELETE CASCADE,
    tarea_id UUID REFERENCES ia_tareas(id) ON DELETE SET NULL,
    flujo_id UUID REFERENCES ia_flujos(id) ON DELETE SET NULL,
    proponer_respuesta BOOLEAN NOT NULL DEFAULT TRUE,
    estado VARCHAR(20) NOT NULL DEFAULT 'en_curso',
    error_codigo VARCHAR(40),
    -- Código por el que no hubo respuesta propuesta (no se pudo iniciar o el flujo falló); NULL si no hubo problema.
    respuesta_codigo VARCHAR(40),
    -- Sugerencias de respuesta (puntos clave del analista) descartadas por mencionar datos que no estaban en el documento.
    puntos_descartados SMALLINT NOT NULL DEFAULT 0,
    citas JSONB NOT NULL DEFAULT '[]'::jsonb,
    creado_por UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_analisis ADD COLUMN IF NOT EXISTS puntos_descartados SMALLINT NOT NULL DEFAULT 0;
ALTER TABLE ia_analisis DROP CONSTRAINT IF EXISTS ia_analisis_estado_check;
ALTER TABLE ia_analisis ADD CONSTRAINT ia_analisis_estado_check
    CHECK (estado IN ('en_curso', 'completado', 'fallido'));

CREATE INDEX IF NOT EXISTS idx_ia_analisis_documento ON ia_analisis(documento_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_analisis_caso ON ia_analisis(caso_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_analisis_tarea ON ia_analisis(tarea_id);
-- Un análisis en curso por documento (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_analisis_en_curso_documento ON ia_analisis(documento_id) WHERE estado = 'en_curso';
-- Un flujo pertenece a un solo análisis: impide encadenar dos veces.
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_analisis_flujo ON ia_analisis(flujo_id) WHERE flujo_id IS NOT NULL;

-- Módulo Agente (Fase 9): ver migrations/011_agente.sql
CREATE TABLE IF NOT EXISTS ia_conversaciones (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    abogado_id UUID NOT NULL REFERENCES abogados(id) ON DELETE CASCADE,
    caso_id UUID REFERENCES casos(id) ON DELETE CASCADE,
    titulo VARCHAR(120) NOT NULL,
    especialidad VARCHAR(30),
    seudonimos_enviados TEXT[] NOT NULL DEFAULT '{}',
    creado_por_usuario_id UUID REFERENCES usuarios(id) ON DELETE SET NULL,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS idx_ia_conv_abogado ON ia_conversaciones(abogado_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_ia_conv_caso ON ia_conversaciones(caso_id);

CREATE TABLE IF NOT EXISTS ia_mensajes (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    conversacion_id UUID NOT NULL REFERENCES ia_conversaciones(id) ON DELETE CASCADE,
    rol VARCHAR(12) NOT NULL,
    texto_anonimo TEXT,
    contenido JSONB,
    citas JSONB,
    especialidad VARCHAR(30),
    estado VARCHAR(12) NOT NULL DEFAULT 'listo',
    error_codigo VARCHAR(40),
    tarea_id UUID REFERENCES ia_tareas(id) ON DELETE SET NULL,
    referencia_tipo VARCHAR(12),
    referencia_id UUID,
    creado_por_usuario_id UUID,
    created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_rol_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_rol_check CHECK (rol IN ('abogado', 'asistente', 'accion'));
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_estado_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_estado_check CHECK (estado IN ('listo', 'procesando', 'fallido'));
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_referencia_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_referencia_check
    CHECK (referencia_tipo IS NULL OR referencia_tipo IN ('analisis', 'flujo', 'borrador', 'admision'));

CREATE INDEX IF NOT EXISTS idx_ia_mensajes_conv ON ia_mensajes(conversacion_id, created_at);
-- Un mensaje en proceso por conversación (también lo comprueba el servicio con un candado).
CREATE UNIQUE INDEX IF NOT EXISTS ux_ia_mensajes_procesando ON ia_mensajes(conversacion_id) WHERE estado = 'procesando';

ALTER TABLE ia_tareas ALTER COLUMN caso_id DROP NOT NULL;
ALTER TABLE ia_tareas ADD COLUMN IF NOT EXISTS conversacion_id UUID REFERENCES ia_conversaciones(id) ON DELETE CASCADE;
ALTER TABLE ia_tareas DROP CONSTRAINT IF EXISTS ia_tareas_caso_o_conversacion_check;
ALTER TABLE ia_tareas ADD CONSTRAINT ia_tareas_caso_o_conversacion_check
    CHECK (caso_id IS NOT NULL OR conversacion_id IS NOT NULL);
CREATE INDEX IF NOT EXISTS idx_ia_tareas_conversacion ON ia_tareas(conversacion_id);

ALTER TABLE citas ADD COLUMN IF NOT EXISTS caso_id UUID REFERENCES casos(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_citas_caso ON citas(caso_id);

ALTER TABLE anonimizaciones ADD COLUMN IF NOT EXISTS revision_automatica BOOLEAN NOT NULL DEFAULT FALSE;
-- caso_documentos.error_anonimizacion: nombre del error si la anonimización automática al subir falló (visible al abogado).
ALTER TABLE caso_documentos ADD COLUMN IF NOT EXISTS error_anonimizacion VARCHAR(60);
ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion', 'revision_automatica'));

-- Acción `mover` en la auditoría de documentos (traspaso desde una admisión): ver migrations/013_auditoria_mover.sql
ALTER TABLE auditoria_documentos DROP CONSTRAINT IF EXISTS auditoria_documentos_accion_check;
ALTER TABLE auditoria_documentos ADD CONSTRAINT auditoria_documentos_accion_check
    CHECK (accion IN ('subir', 'ver_texto', 'descargar', 'eliminar', 'anonimizar', 'ajustar', 'revisar', 'ver_anonimizacion', 'revision_automatica', 'mover'));

-- Revisión crítica, nuevos tipos de escrito y ficha del cliente (Fase 10): ver migrations/012_revision_y_ficha.sql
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

-- Control procesal (Fase 10C): ver migrations/014_control_procesal.sql
-- Etapas nuevas (lista en src/modules/casos/etapas.ts) y ámbito, fecha y etapa de cada actuación.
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
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS fecha DATE;
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS etapa VARCHAR(50);
-- Solo filas sin etapa (aún sin migrar): así una segunda ejecución no pisa cambios posteriores.
UPDATE caso_actuaciones a SET etapa = c.etapa_procesal,
    ambito = CASE WHEN a.tipo = 'cambio_estado' THEN 'juzgado' ELSE a.ambito END
FROM casos c WHERE c.id = a.caso_id AND a.etapa IS NULL;

-- Etapa de origen de cada cambio de etapa: ver migrations/015_etapa_anterior.sql
ALTER TABLE caso_actuaciones ADD COLUMN IF NOT EXISTS etapa_anterior VARCHAR(50);
COMMENT ON COLUMN clientes.notas IS 'Notas internas: solo las ve el abogado responsable del cliente (y el admin).';

-- ia_mensajes: el chat también puede vincular una revisión crítica (tarjeta dentro de la conversación).
ALTER TABLE ia_mensajes DROP CONSTRAINT IF EXISTS ia_mensajes_referencia_check;
ALTER TABLE ia_mensajes ADD CONSTRAINT ia_mensajes_referencia_check
    CHECK (referencia_tipo IS NULL OR referencia_tipo IN ('analisis', 'flujo', 'borrador', 'admision', 'revision'));

-- Bloqueos de horario del abogado: ver migrations/016_bloqueos.sql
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

-- Simplificación del modelo: ver migrations/017_simplificar_campos.sql
-- Columnas SIN USO (no se borran; se podrán eliminar más adelante): citas.tipo_caso_id, citas.oficina_id, citas.urgencia,
-- casos.tipo_caso_id, casos.prioridad, clientes.plataforma, clientes.user_id_plataforma.
ALTER TABLE citas ALTER COLUMN tipo_caso_id DROP NOT NULL;
ALTER TABLE citas ALTER COLUMN oficina_id DROP NOT NULL;
ALTER TABLE citas ALTER COLUMN urgencia DROP DEFAULT;
ALTER TABLE casos ALTER COLUMN prioridad DROP NOT NULL;
ALTER TABLE casos ALTER COLUMN prioridad DROP DEFAULT;
COMMENT ON COLUMN citas.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN citas.oficina_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN citas.urgencia IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN casos.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN casos.prioridad IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN clientes.plataforma IS 'SIN USO desde 017: se podrá eliminar.';
COMMENT ON COLUMN clientes.user_id_plataforma IS 'SIN USO desde 017: se podrá eliminar.';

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

-- ============================================
-- ÍNDICES PARA MEJORAR RENDIMIENTO
-- ============================================

CREATE INDEX idx_citas_fecha ON citas(fecha);
CREATE INDEX idx_citas_estado ON citas(estado);
CREATE INDEX idx_citas_abogado_id ON citas(abogado_id);
CREATE INDEX idx_citas_cliente_id ON citas(cliente_id);
CREATE INDEX idx_citas_origen ON citas(origen);
CREATE INDEX idx_tipos_caso_area_derecho_id ON tipos_caso(area_derecho_id);
CREATE INDEX idx_abogados_oficina_id ON abogados(oficina_id);
CREATE INDEX idx_notificaciones_cita_id ON notificaciones(cita_id);

-- ============================================
-- DATOS INICIALES
-- ============================================

-- Usuario Admin por defecto
-- Password: admin123 (hasheado con bcrypt)
INSERT INTO usuarios (nombre_completo, email, password, rol, activo) VALUES
('Administrador', 'admin@bufete.com', '$2b$10$EIXYGJx5IvDzqvQvP/Z3M.xH0qKx7FRo6t5qN8kfGP4Xq6YZX8jXW', 'admin', TRUE);

-- Oficinas
INSERT INTO oficinas (nombre, direccion, telefono, activo) VALUES
('Oficina Principal', 'Av. Principal #123, La Paz', '2-2123456', TRUE),
('Sucursal El Alto', 'Calle 16 de Julio #456, El Alto', '2-2987654', TRUE),
('Sucursal Zona Sur', 'Av. Montenegro #789, La Paz', '2-2456789', TRUE);

-- Áreas de Derecho
INSERT INTO areas_derecho (nombre, descripcion, color, activo) VALUES
('Derecho Familiar', 'Divorcios, custodia, pensiones alimenticias', '#FF6B6B', TRUE),
('Derecho Civil', 'Contratos, propiedad, arrendamientos', '#4ECDC4', TRUE),
('Derecho Penal', 'Denuncias, defensa penal, querellas', '#FFE66D', TRUE),
('Derecho Laboral', 'Despidos, liquidaciones, demandas laborales', '#95E1D3', TRUE);

-- Tipos de Caso (relacionados con Áreas de Derecho)
-- Nota: Necesitas reemplazar los UUIDs con los IDs reales generados
-- Ejecutar después: SELECT id, nombre FROM areas_derecho;

-- Tipos de Cita
INSERT INTO tipos_cita (nombre, descripcion, duracion_estimada_minutos, activo) VALUES
('Consulta Inicial', 'Primera consulta con el cliente', 30, TRUE),
('Audiencia', 'Asistencia a audiencia judicial', 120, TRUE),
('Firma de Documentos', 'Firma de contratos y documentos legales', 30, TRUE),
('Seguimiento de Caso', 'Reunión de seguimiento del caso', 45, TRUE),
('Consulta Virtual', 'Consulta por videollamada', 30, TRUE);

-- Abogados (necesitas reemplazar el oficina_id con un UUID real)
-- Ejecutar después: SELECT id, nombre FROM oficinas;

-- Ejemplo de creación de abogados (reemplaza 'UUID_OFICINA_1' con el ID real)
/*
INSERT INTO abogados (nombre, especialidad, email, telefono, oficina_id, plataforma_notificacion, recibir_notificaciones, activo) VALUES
('Dr. Carlos Mendoza', 'Derecho Familiar', 'cmendoza@bufete.com', '72345678', 'UUID_OFICINA_1', 'whatsapp', TRUE, TRUE),
('Dra. María López', 'Derecho Civil', 'mlopez@bufete.com', '72456789', 'UUID_OFICINA_1', 'telegram', TRUE, TRUE),
('Dr. Juan Pérez', 'Derecho Penal', 'jperez@bufete.com', '72567890', 'UUID_OFICINA_2', 'whatsapp', TRUE, TRUE);
*/

-- ============================================
-- COMENTARIOS SOBRE LAS TABLAS
-- ============================================

COMMENT ON TABLE citas IS 'Tabla principal que almacena todas las citas del bufete';
COMMENT ON TABLE usuarios IS 'Usuarios del panel: admin y abogado';
COMMENT ON TABLE abogados IS 'Abogados del bufete (usuario_id: cuenta con la que entran al panel)';
COMMENT ON TABLE clientes IS 'Clientes que solicitan citas';
COMMENT ON TABLE notificaciones IS 'Registro de notificaciones enviadas';

-- ============================================
-- FINALIZADO
-- ============================================

-- Para verificar que todo se creó correctamente:
SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name;
