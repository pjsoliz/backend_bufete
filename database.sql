-- ============================================================================
-- Bufete Genesis: esquema completo de la base de datos
-- ============================================================================
-- Generado con `pg_dump --schema-only --no-owner --no-privileges` de la base al día con la migración 024,
-- más los datos de catálogo (oficinas, áreas de derecho, tipos de cita y de caso, planes de suscripción) y el usuario administrador SIN
-- contraseña utilizable. No contiene datos personales de clientes.
--
-- Instalación nueva:
--   1. Crear la base:            CREATE DATABASE bufete_genesis;
--   2. Cargar este archivo:      psql -U postgres -d bufete_genesis -v ON_ERROR_STOP=1 -f database.sql
--   3. Dar contraseña al admin:  ADMIN_PASSWORD_INICIAL=<clave de 10+ caracteres> node scripts/seed-dev.js
--      (o sin la variable: genera una aleatoria y la imprime una sola vez)
-- Las migraciones posteriores se aplican con `node scripts/migrar.js`; la tabla schema_migrations ya viene marcada
-- con las incluidas aquí. Para regenerar este archivo, ver docs/RESPALDOS.md (sección «Regenerar database.sql»).
-- ============================================================================

--
-- PostgreSQL database dump
--


-- Dumped from database version 18.6 (Debian 18.6-1.pgdg13+2)
-- Dumped by pg_dump version 18.6 (Debian 18.6-1.pgdg13+2)

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: uuid-ossp; Type: EXTENSION; Schema: -; Owner: -
--

CREATE EXTENSION IF NOT EXISTS "uuid-ossp" WITH SCHEMA public;


--
-- Name: EXTENSION "uuid-ossp"; Type: COMMENT; Schema: -; Owner: -
--

COMMENT ON EXTENSION "uuid-ossp" IS 'generate universally unique identifiers (UUIDs)';


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: abogados; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.abogados (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(255) NOT NULL,
    especialidad character varying(50),
    email character varying(255),
    telefono character varying(20),
    oficina_id uuid,
    plataforma_notificacion character varying(20),
    user_id_telegram character varying(100),
    numero_whatsapp character varying(20),
    recibir_notificaciones boolean DEFAULT true,
    activo boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    usuario_id uuid
);


--
-- Name: TABLE abogados; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.abogados IS 'Abogados del bufete (NO tienen acceso al panel)';


--
-- Name: COLUMN abogados.user_id_telegram; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.abogados.user_id_telegram IS 'SIN USO desde 018 (Telegram se descartó): se podrá eliminar.';


--
-- Name: aceptaciones_legales; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.aceptaciones_legales (
    usuario_id uuid NOT NULL,
    version date NOT NULL,
    huella character(64) NOT NULL,
    aceptado_en timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: COLUMN aceptaciones_legales.version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.aceptaciones_legales.version IS 'Fecha de vigencia de los textos (LEGAL_VIGENTE_DESDE).';


--
-- Name: COLUMN aceptaciones_legales.huella; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.aceptaciones_legales.huella IS 'SHA-256 de los términos y la política de privacidad tal como se mostraron.';


--
-- Name: anonimizaciones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.anonimizaciones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    documento_id uuid NOT NULL,
    texto_anonimo text NOT NULL,
    entidades jsonb DEFAULT '[]'::jsonb NOT NULL,
    ajustes jsonb DEFAULT '{"quitar": [], "agregar": []}'::jsonb NOT NULL,
    cobertura jsonb DEFAULT '{}'::jsonb NOT NULL,
    estado character varying(20) DEFAULT 'borrador'::character varying NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    revisado_por_usuario_id uuid,
    revisado_en timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    version_mapa integer DEFAULT 0 NOT NULL,
    revision_automatica boolean DEFAULT false NOT NULL,
    CONSTRAINT anonimizaciones_estado_check CHECK (((estado)::text = ANY ((ARRAY['borrador'::character varying, 'revisado'::character varying])::text[])))
);


--
-- Name: areas_derecho; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.areas_derecho (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(50) NOT NULL,
    descripcion text,
    color character varying(20),
    activo boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: auditoria_documentos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.auditoria_documentos (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    documento_id uuid,
    caso_id uuid,
    usuario_id uuid,
    accion character varying(20) NOT NULL,
    fecha timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    version integer,
    CONSTRAINT auditoria_documentos_accion_check CHECK (((accion)::text = ANY ((ARRAY['subir'::character varying, 'ver_texto'::character varying, 'descargar'::character varying, 'eliminar'::character varying, 'anonimizar'::character varying, 'ajustar'::character varying, 'revisar'::character varying, 'ver_anonimizacion'::character varying, 'revision_automatica'::character varying, 'mover'::character varying])::text[])))
);


--
-- Name: avisos_vencimiento; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.avisos_vencimiento (
    usuario_id uuid NOT NULL,
    vence_el date NOT NULL,
    hito character varying(10) NOT NULL,
    enviado_en timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT avisos_vencimiento_hito_check CHECK (((hito)::text = ANY ((ARRAY['7'::character varying, '3'::character varying, '1'::character varying, 'vencida'::character varying, 'lectura'::character varying])::text[])))
);


--
-- Name: bloqueos_horario; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bloqueos_horario (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    abogado_id uuid NOT NULL,
    fecha_inicio date NOT NULL,
    fecha_fin date NOT NULL,
    hora_inicio time without time zone,
    hora_fin time without time zone,
    motivo character varying(120),
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT now() NOT NULL,
    CONSTRAINT bloqueos_horario_fechas_check CHECK ((fecha_fin >= fecha_inicio)),
    CONSTRAINT bloqueos_horario_horas_check CHECK ((((hora_inicio IS NULL) AND (hora_fin IS NULL)) OR ((hora_inicio IS NOT NULL) AND (hora_fin IS NOT NULL) AND (hora_fin > hora_inicio))))
);


--
-- Name: caso_actuaciones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caso_actuaciones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    tipo character varying(50) NOT NULL,
    titulo character varying(255) NOT NULL,
    descripcion text,
    usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    ambito character varying(20) DEFAULT 'despacho'::character varying NOT NULL,
    fecha date,
    etapa character varying(50),
    etapa_anterior character varying(50),
    CONSTRAINT caso_actuaciones_ambito_check CHECK (((ambito)::text = ANY ((ARRAY['juzgado'::character varying, 'despacho'::character varying])::text[])))
);


--
-- Name: caso_documentos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caso_documentos (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    nombre_archivo character varying(255) NOT NULL,
    tipo_documento character varying(50) DEFAULT 'otro'::character varying NOT NULL,
    mime_type character varying(120),
    ruta_archivo text,
    texto_extraido text,
    texto_anonimizado text,
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    tamano_bytes integer,
    hash_sha256 character varying(64),
    caracteres integer,
    estado_texto character varying(20) DEFAULT 'pendiente'::character varying NOT NULL,
    error_anonimizacion character varying(60),
    CONSTRAINT caso_documentos_estado_texto_check CHECK (((estado_texto)::text = ANY ((ARRAY['pendiente'::character varying, 'extraido'::character varying, 'sin_texto'::character varying, 'error'::character varying])::text[])))
);


--
-- Name: caso_seudonimos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.caso_seudonimos (
    caso_id uuid NOT NULL,
    mapa_cifrado text NOT NULL,
    version integer DEFAULT 1 NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: casos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.casos (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    codigo_caso character varying(50) NOT NULL,
    titulo character varying(255) NOT NULL,
    descripcion text,
    cliente_id uuid,
    abogado_id uuid NOT NULL,
    area_derecho_id uuid,
    tipo_caso_id uuid,
    cita_origen_id uuid,
    estado character varying(50) DEFAULT 'en_evaluacion'::character varying NOT NULL,
    etapa_procesal character varying(100) DEFAULT 'inicio'::character varying NOT NULL,
    prioridad character varying(20),
    nurej character varying(100),
    juzgado character varying(255),
    fecha_inicio date DEFAULT CURRENT_DATE NOT NULL,
    fecha_proximo_vencimiento date,
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    fecha_cierre date,
    ia_consentimiento_en timestamp without time zone,
    ia_consentimiento_por uuid,
    CONSTRAINT casos_cliente_o_admision_check CHECK (((cliente_id IS NOT NULL) OR ((estado)::text = 'admision'::text)))
);


--
-- Name: COLUMN casos.tipo_caso_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.casos.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN casos.prioridad; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.casos.prioridad IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN casos.fecha_cierre; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.casos.fecha_cierre IS 'Día (hora de Bolivia) en que el caso pasó a cerrado o archivado; NULL mientras está abierto.';


--
-- Name: COLUMN casos.ia_consentimiento_en; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.casos.ia_consentimiento_en IS 'Cuándo se registró que el cliente autoriza usar IA en este caso; NULL = sin autorización.';


--
-- Name: COLUMN casos.ia_consentimiento_por; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.casos.ia_consentimiento_por IS 'Usuario que registró la autorización.';


--
-- Name: citas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.citas (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    cliente_id uuid NOT NULL,
    abogado_id uuid NOT NULL,
    area_derecho_id uuid NOT NULL,
    tipo_caso_id uuid,
    tipo_cita_id uuid NOT NULL,
    oficina_id uuid,
    fecha date NOT NULL,
    hora time without time zone NOT NULL,
    descripcion text,
    notas_adicionales text,
    estado character varying(50) DEFAULT 'pendiente'::character varying,
    urgencia character varying(20),
    origen character varying(50) NOT NULL,
    telefono_contacto character varying(20),
    recordatorio_enviado boolean DEFAULT false,
    fecha_recordatorio_enviado timestamp without time zone,
    creado_por_usuario_id uuid,
    cancelada_por_usuario_id uuid,
    motivo_cancelacion text,
    fecha_cancelacion timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    caso_id uuid
);


--
-- Name: TABLE citas; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.citas IS 'Tabla principal que almacena todas las citas del bufete';


--
-- Name: COLUMN citas.tipo_caso_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.citas.tipo_caso_id IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN citas.oficina_id; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.citas.oficina_id IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN citas.urgencia; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.citas.urgencia IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: clientes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.clientes (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre_completo character varying(255) NOT NULL,
    telefono character varying(20),
    email character varying(255),
    plataforma character varying(20),
    user_id_plataforma character varying(100),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    abogado_id uuid,
    ci character varying(20),
    ci_extension character varying(5),
    direccion character varying(255),
    fecha_nacimiento date,
    estado_civil character varying(20),
    ocupacion character varying(100),
    notas text,
    archivado_en timestamp without time zone,
    CONSTRAINT clientes_ci_extension_check CHECK (((ci_extension IS NULL) OR ((ci_extension)::text = ANY ((ARRAY['LP'::character varying, 'CB'::character varying, 'SC'::character varying, 'OR'::character varying, 'PT'::character varying, 'CH'::character varying, 'TJ'::character varying, 'BE'::character varying, 'PD'::character varying])::text[])))),
    CONSTRAINT clientes_estado_civil_check CHECK (((estado_civil IS NULL) OR ((estado_civil)::text = ANY ((ARRAY['soltero'::character varying, 'casado'::character varying, 'divorciado'::character varying, 'viudo'::character varying, 'union_libre'::character varying])::text[]))))
);


--
-- Name: TABLE clientes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.clientes IS 'Clientes que solicitan citas';


--
-- Name: COLUMN clientes.plataforma; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.clientes.plataforma IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN clientes.user_id_plataforma; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.clientes.user_id_plataforma IS 'SIN USO desde 017: se podrá eliminar.';


--
-- Name: COLUMN clientes.notas; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.clientes.notas IS 'Notas internas: solo las ve el abogado responsable del cliente (y el admin).';


--
-- Name: COLUMN clientes.archivado_en; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.clientes.archivado_en IS 'Cuándo se archivó el cliente; NULL = vigente.';


--
-- Name: dos_pasos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.dos_pasos (
    usuario_id uuid NOT NULL,
    secreto_cifrado text NOT NULL,
    activado_en timestamp with time zone,
    ultimo_paso bigint DEFAULT 0 NOT NULL,
    codigos_respaldo text[] DEFAULT '{}'::text[] NOT NULL,
    fallos smallint DEFAULT 0 NOT NULL,
    bloqueado_hasta timestamp with time zone
);


--
-- Name: COLUMN dos_pasos.secreto_cifrado; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.dos_pasos.secreto_cifrado IS 'Secreto TOTP cifrado (AES-256-GCM) con ANONIMIZACION_CLAVE.';


--
-- Name: COLUMN dos_pasos.ultimo_paso; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.dos_pasos.ultimo_paso IS 'Último intervalo de 30 s aceptado: un código no vale dos veces.';


--
-- Name: COLUMN dos_pasos.codigos_respaldo; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.dos_pasos.codigos_respaldo IS 'HMAC de los códigos de un solo uso que quedan.';


--
-- Name: eventos_cuenta; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.eventos_cuenta (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    usuario_id uuid,
    accion character varying(30) NOT NULL,
    recuento jsonb DEFAULT '{}'::jsonb NOT NULL,
    fecha timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT eventos_cuenta_accion_check CHECK (((accion)::text = ANY ((ARRAY['exportar_datos'::character varying, 'borrar_datos'::character varying])::text[])))
);


--
-- Name: COLUMN eventos_cuenta.recuento; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.eventos_cuenta.recuento IS 'Cuántos clientes, casos, citas y documentos. Sin nombres ni contenido.';


--
-- Name: ia_analisis; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_analisis (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    documento_id uuid NOT NULL,
    tarea_id uuid,
    flujo_id uuid,
    proponer_respuesta boolean DEFAULT true NOT NULL,
    estado character varying(20) DEFAULT 'en_curso'::character varying NOT NULL,
    error_codigo character varying(40),
    respuesta_codigo character varying(40),
    citas jsonb DEFAULT '[]'::jsonb NOT NULL,
    creado_por uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    puntos_descartados smallint DEFAULT 0 NOT NULL,
    CONSTRAINT ia_analisis_estado_check CHECK (((estado)::text = ANY ((ARRAY['en_curso'::character varying, 'completado'::character varying, 'fallido'::character varying])::text[])))
);


--
-- Name: ia_auditoria; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_auditoria (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tarea_id uuid,
    usuario_id uuid,
    caso_id uuid,
    agente character varying(40) NOT NULL,
    proveedor character varying(40) NOT NULL,
    modelo character varying(80),
    prompt_version character varying(20),
    huella_prompt character varying(64),
    tokens_entrada integer DEFAULT 0 NOT NULL,
    tokens_salida integer DEFAULT 0 NOT NULL,
    duracion_ms integer DEFAULT 0 NOT NULL,
    resultado character varying(40) NOT NULL,
    fecha timestamp with time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    referencia_id uuid
);


--
-- Name: ia_borradores; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_borradores (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    flujo_id uuid NOT NULL,
    version integer NOT NULL,
    contenido_anonimo jsonb NOT NULL,
    informe_contraparte jsonb,
    evaluacion_juez jsonb,
    citas jsonb DEFAULT '[]'::jsonb NOT NULL,
    contenido_editado text,
    estado character varying(20) DEFAULT 'borrador'::character varying NOT NULL,
    aprobado_por uuid,
    aprobado_en timestamp with time zone,
    creado_por uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ia_borradores_estado_check CHECK (((estado)::text = ANY ((ARRAY['borrador'::character varying, 'aprobado'::character varying, 'descartado'::character varying])::text[])))
);


--
-- Name: COLUMN ia_borradores.contenido_editado; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.ia_borradores.contenido_editado IS 'Texto real del abogado (con datos personales). Solo en el servidor: NUNCA se envía a la IA ni se lee desde rutas de IA.';


--
-- Name: ia_conversaciones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_conversaciones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    abogado_id uuid NOT NULL,
    caso_id uuid,
    titulo character varying(120) NOT NULL,
    especialidad character varying(30),
    seudonimos_enviados text[] DEFAULT '{}'::text[] NOT NULL,
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: ia_flujos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_flujos (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    tipo_escrito character varying(30) NOT NULL,
    documento_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    instrucciones_anonimas text,
    estado character varying(20) DEFAULT 'en_curso'::character varying NOT NULL,
    vuelta smallint DEFAULT 0 NOT NULL,
    paso_actual character varying(20) DEFAULT 'redactor'::character varying NOT NULL,
    tarea_actual_id uuid,
    borrador_id uuid,
    error_codigo character varying(40),
    seudonimos_enviados text[] DEFAULT '{}'::text[] NOT NULL,
    escenario character varying(20),
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ia_flujos_estado_check CHECK (((estado)::text = ANY ((ARRAY['en_curso'::character varying, 'completado'::character varying, 'fallido'::character varying])::text[]))),
    CONSTRAINT ia_flujos_paso_check CHECK (((paso_actual)::text = ANY ((ARRAY['redactor'::character varying, 'contraparte'::character varying, 'juez'::character varying])::text[]))),
    CONSTRAINT ia_flujos_tipo_check CHECK (((tipo_escrito)::text = ANY ((ARRAY['demanda'::character varying, 'contestacion'::character varying, 'memorial'::character varying, 'recurso'::character varying, 'otro'::character varying, 'dictamen'::character varying, 'informe_cliente'::character varying, 'conciliacion'::character varying, 'estrategia_probatoria'::character varying])::text[]))),
    CONSTRAINT ia_flujos_vuelta_check CHECK (((vuelta >= 0) AND (vuelta <= 2)))
);


--
-- Name: ia_mensajes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_mensajes (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    conversacion_id uuid NOT NULL,
    rol character varying(12) NOT NULL,
    texto_anonimo text,
    contenido jsonb,
    citas jsonb,
    especialidad character varying(30),
    estado character varying(12) DEFAULT 'listo'::character varying NOT NULL,
    error_codigo character varying(40),
    tarea_id uuid,
    referencia_tipo character varying(12),
    referencia_id uuid,
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ia_mensajes_estado_check CHECK (((estado)::text = ANY ((ARRAY['listo'::character varying, 'procesando'::character varying, 'fallido'::character varying])::text[]))),
    CONSTRAINT ia_mensajes_referencia_check CHECK (((referencia_tipo IS NULL) OR ((referencia_tipo)::text = ANY ((ARRAY['analisis'::character varying, 'flujo'::character varying, 'borrador'::character varying, 'admision'::character varying, 'revision'::character varying])::text[])))),
    CONSTRAINT ia_mensajes_rol_check CHECK (((rol)::text = ANY ((ARRAY['abogado'::character varying, 'asistente'::character varying, 'accion'::character varying])::text[])))
);


--
-- Name: ia_revisiones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_revisiones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid NOT NULL,
    borrador_id uuid,
    documento_id uuid,
    tarea_id uuid,
    estado character varying(20) DEFAULT 'en_curso'::character varying NOT NULL,
    error_codigo character varying(40),
    citas jsonb DEFAULT '[]'::jsonb NOT NULL,
    creado_por uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT ia_revisiones_estado_check CHECK (((estado)::text = ANY ((ARRAY['en_curso'::character varying, 'completado'::character varying, 'fallido'::character varying])::text[]))),
    CONSTRAINT ia_revisiones_origen_check CHECK ((((borrador_id IS NOT NULL) AND (documento_id IS NULL)) OR ((borrador_id IS NULL) AND (documento_id IS NOT NULL))))
);


--
-- Name: ia_tareas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.ia_tareas (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    caso_id uuid,
    agente character varying(40) NOT NULL,
    documento_ids jsonb DEFAULT '[]'::jsonb NOT NULL,
    estado character varying(20) DEFAULT 'en_cola'::character varying NOT NULL,
    prompt_version character varying(20) NOT NULL,
    resultado jsonb,
    error_codigo character varying(40),
    intentos integer DEFAULT 0 NOT NULL,
    escenario character varying(20),
    creado_por_usuario_id uuid,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    seudonimos_enviados text[] DEFAULT '{}'::text[] NOT NULL,
    flujo_id uuid,
    flujo_vuelta smallint,
    contexto jsonb,
    conversacion_id uuid,
    CONSTRAINT ia_tareas_caso_o_conversacion_check CHECK (((caso_id IS NOT NULL) OR (conversacion_id IS NOT NULL))),
    CONSTRAINT ia_tareas_estado_check CHECK (((estado)::text = ANY ((ARRAY['en_cola'::character varying, 'procesando'::character varying, 'completada'::character varying, 'fallida'::character varying])::text[])))
);


--
-- Name: norma_articulos; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.norma_articulos (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    norma_id uuid NOT NULL,
    numero_articulo character varying(20) NOT NULL,
    epigrafe character varying(300),
    texto text NOT NULL,
    vigente boolean DEFAULT true NOT NULL,
    busqueda tsvector GENERATED ALWAYS AS (to_tsvector('spanish'::regconfig, (((COALESCE(epigrafe, ''::character varying))::text || ' '::text) || texto))) STORED,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: normas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.normas (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(200) NOT NULL,
    numero character varying(50),
    fecha date,
    vigente boolean DEFAULT true NOT NULL,
    fuente_oficial text,
    ficticia boolean DEFAULT false NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: notificaciones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.notificaciones (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    tipo character varying(50) NOT NULL,
    destinatario_tipo character varying(20) NOT NULL,
    destinatario_id uuid NOT NULL,
    cita_id uuid,
    plataforma character varying(20) NOT NULL,
    mensaje text NOT NULL,
    estado character varying(20) DEFAULT 'pendiente'::character varying,
    error_mensaje text,
    enviado_at timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: TABLE notificaciones; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.notificaciones IS 'SIN USO desde 018 (la entidad y el módulo se eliminaron): se podrá eliminar.';


--
-- Name: oficinas; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.oficinas (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(100) NOT NULL,
    direccion text,
    telefono character varying(20),
    activo boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: pagos_suscripcion; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.pagos_suscripcion (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    usuario_id uuid,
    cuenta_nombre character varying(255) NOT NULL,
    plan_id uuid NOT NULL,
    plan_nombre character varying(60) NOT NULL,
    meses smallint NOT NULL,
    monto numeric(10,2) NOT NULL,
    metodo character varying(20) NOT NULL,
    referencia character varying(120),
    pagado_el date NOT NULL,
    cubre_desde date NOT NULL,
    cubre_hasta date NOT NULL,
    anterior_plan_id uuid,
    anterior_en_prueba boolean,
    anterior_vence_el date,
    registrado_por uuid,
    anulado_en timestamp without time zone,
    anulado_por uuid,
    anulado_motivo character varying(200),
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT pagos_suscripcion_check CHECK ((cubre_hasta >= cubre_desde)),
    CONSTRAINT pagos_suscripcion_meses_check CHECK (((meses >= 1) AND (meses <= 24))),
    CONSTRAINT pagos_suscripcion_metodo_check CHECK (((metodo)::text = ANY ((ARRAY['qr'::character varying, 'transferencia'::character varying, 'efectivo'::character varying, 'otro'::character varying])::text[]))),
    CONSTRAINT pagos_suscripcion_monto_check CHECK ((monto >= (0)::numeric))
);


--
-- Name: COLUMN pagos_suscripcion.anterior_vence_el; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.pagos_suscripcion.anterior_vence_el IS 'Estado de la suscripción antes del pago (anterior_*), para deshacerlo al anular. NULL = no tenía.';


--
-- Name: planes; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.planes (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(60) NOT NULL,
    precio_mensual numeric(10,2) NOT NULL,
    tokens_mes integer NOT NULL,
    activo boolean DEFAULT true NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    CONSTRAINT planes_precio_mensual_check CHECK ((precio_mensual >= (0)::numeric)),
    CONSTRAINT planes_tokens_mes_check CHECK ((tokens_mes >= 0))
);


--
-- Name: COLUMN planes.precio_mensual; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.planes.precio_mensual IS 'Precio por mes en bolivianos.';


--
-- Name: COLUMN planes.tokens_mes; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.planes.tokens_mes IS 'Tokens de IA (entrada + salida) incluidos por mes calendario de Bolivia.';


--
-- Name: schema_migrations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.schema_migrations (
    nombre character varying(255) NOT NULL,
    aplicada_en timestamp without time zone DEFAULT now() NOT NULL
);


--
-- Name: suscripciones; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.suscripciones (
    usuario_id uuid NOT NULL,
    plan_id uuid NOT NULL,
    en_prueba boolean DEFAULT true NOT NULL,
    vence_el date NOT NULL,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);


--
-- Name: COLUMN suscripciones.vence_el; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.suscripciones.vence_el IS 'Último día cubierto, incluido.';


--
-- Name: tipos_caso; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tipos_caso (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    area_derecho_id uuid NOT NULL,
    nombre character varying(100) NOT NULL,
    descripcion text,
    activo boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: tipos_cita; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.tipos_cita (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre character varying(100) NOT NULL,
    descripcion text,
    duracion_estimada_minutos integer,
    activo boolean DEFAULT true,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP
);


--
-- Name: usuarios; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.usuarios (
    id uuid DEFAULT public.uuid_generate_v4() NOT NULL,
    nombre_completo character varying(255) NOT NULL,
    email character varying(255) NOT NULL,
    password character varying(255) NOT NULL,
    rol character varying(20) DEFAULT 'abogado'::character varying,
    activo boolean DEFAULT true,
    ultimo_acceso timestamp without time zone,
    created_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    updated_at timestamp without time zone DEFAULT CURRENT_TIMESTAMP,
    reset_password_token character varying(255),
    reset_password_expires timestamp without time zone,
    token_version integer DEFAULT 0 NOT NULL,
    CONSTRAINT usuarios_rol_check CHECK (((rol)::text = ANY ((ARRAY['admin'::character varying, 'abogado'::character varying])::text[])))
);


--
-- Name: TABLE usuarios; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON TABLE public.usuarios IS 'Usuarios del panel administrativo (NO incluye abogados)';


--
-- Name: COLUMN usuarios.token_version; Type: COMMENT; Schema: public; Owner: -
--

COMMENT ON COLUMN public.usuarios.token_version IS 'Versión de sesión: va dentro del JWT; subirla invalida los tokens anteriores.';


--
-- Name: abogados abogados_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abogados
    ADD CONSTRAINT abogados_pkey PRIMARY KEY (id);


--
-- Name: abogados abogados_usuario_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abogados
    ADD CONSTRAINT abogados_usuario_id_key UNIQUE (usuario_id);


--
-- Name: aceptaciones_legales aceptaciones_legales_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceptaciones_legales
    ADD CONSTRAINT aceptaciones_legales_pkey PRIMARY KEY (usuario_id, version, huella);


--
-- Name: anonimizaciones anonimizaciones_documento_id_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anonimizaciones
    ADD CONSTRAINT anonimizaciones_documento_id_key UNIQUE (documento_id);


--
-- Name: anonimizaciones anonimizaciones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anonimizaciones
    ADD CONSTRAINT anonimizaciones_pkey PRIMARY KEY (id);


--
-- Name: areas_derecho areas_derecho_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.areas_derecho
    ADD CONSTRAINT areas_derecho_pkey PRIMARY KEY (id);


--
-- Name: auditoria_documentos auditoria_documentos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria_documentos
    ADD CONSTRAINT auditoria_documentos_pkey PRIMARY KEY (id);


--
-- Name: avisos_vencimiento avisos_vencimiento_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.avisos_vencimiento
    ADD CONSTRAINT avisos_vencimiento_pkey PRIMARY KEY (usuario_id, vence_el, hito);


--
-- Name: bloqueos_horario bloqueos_horario_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bloqueos_horario
    ADD CONSTRAINT bloqueos_horario_pkey PRIMARY KEY (id);


--
-- Name: caso_actuaciones caso_actuaciones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_actuaciones
    ADD CONSTRAINT caso_actuaciones_pkey PRIMARY KEY (id);


--
-- Name: caso_documentos caso_documentos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_documentos
    ADD CONSTRAINT caso_documentos_pkey PRIMARY KEY (id);


--
-- Name: caso_seudonimos caso_seudonimos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_seudonimos
    ADD CONSTRAINT caso_seudonimos_pkey PRIMARY KEY (caso_id);


--
-- Name: casos casos_codigo_caso_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_codigo_caso_key UNIQUE (codigo_caso);


--
-- Name: casos casos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_pkey PRIMARY KEY (id);


--
-- Name: citas citas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_pkey PRIMARY KEY (id);


--
-- Name: clientes clientes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clientes
    ADD CONSTRAINT clientes_pkey PRIMARY KEY (id);


--
-- Name: dos_pasos dos_pasos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dos_pasos
    ADD CONSTRAINT dos_pasos_pkey PRIMARY KEY (usuario_id);


--
-- Name: eventos_cuenta eventos_cuenta_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eventos_cuenta
    ADD CONSTRAINT eventos_cuenta_pkey PRIMARY KEY (id);


--
-- Name: ia_analisis ia_analisis_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_pkey PRIMARY KEY (id);


--
-- Name: ia_auditoria ia_auditoria_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_auditoria
    ADD CONSTRAINT ia_auditoria_pkey PRIMARY KEY (id);


--
-- Name: ia_borradores ia_borradores_flujo_id_version_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_flujo_id_version_key UNIQUE (flujo_id, version);


--
-- Name: ia_borradores ia_borradores_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_pkey PRIMARY KEY (id);


--
-- Name: ia_conversaciones ia_conversaciones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_conversaciones
    ADD CONSTRAINT ia_conversaciones_pkey PRIMARY KEY (id);


--
-- Name: ia_flujos ia_flujos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_flujos
    ADD CONSTRAINT ia_flujos_pkey PRIMARY KEY (id);


--
-- Name: ia_mensajes ia_mensajes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_mensajes
    ADD CONSTRAINT ia_mensajes_pkey PRIMARY KEY (id);


--
-- Name: ia_revisiones ia_revisiones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_pkey PRIMARY KEY (id);


--
-- Name: ia_tareas ia_tareas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_tareas
    ADD CONSTRAINT ia_tareas_pkey PRIMARY KEY (id);


--
-- Name: norma_articulos norma_articulos_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.norma_articulos
    ADD CONSTRAINT norma_articulos_pkey PRIMARY KEY (id);


--
-- Name: norma_articulos norma_articulos_unico; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.norma_articulos
    ADD CONSTRAINT norma_articulos_unico UNIQUE (norma_id, numero_articulo);


--
-- Name: normas normas_nombre_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.normas
    ADD CONSTRAINT normas_nombre_key UNIQUE (nombre);


--
-- Name: normas normas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.normas
    ADD CONSTRAINT normas_pkey PRIMARY KEY (id);


--
-- Name: notificaciones notificaciones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notificaciones
    ADD CONSTRAINT notificaciones_pkey PRIMARY KEY (id);


--
-- Name: oficinas oficinas_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.oficinas
    ADD CONSTRAINT oficinas_pkey PRIMARY KEY (id);


--
-- Name: pagos_suscripcion pagos_suscripcion_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_pkey PRIMARY KEY (id);


--
-- Name: planes planes_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.planes
    ADD CONSTRAINT planes_pkey PRIMARY KEY (id);


--
-- Name: schema_migrations schema_migrations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.schema_migrations
    ADD CONSTRAINT schema_migrations_pkey PRIMARY KEY (nombre);


--
-- Name: suscripciones suscripciones_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suscripciones
    ADD CONSTRAINT suscripciones_pkey PRIMARY KEY (usuario_id);


--
-- Name: tipos_caso tipos_caso_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipos_caso
    ADD CONSTRAINT tipos_caso_pkey PRIMARY KEY (id);


--
-- Name: tipos_cita tipos_cita_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipos_cita
    ADD CONSTRAINT tipos_cita_pkey PRIMARY KEY (id);


--
-- Name: usuarios usuarios_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usuarios
    ADD CONSTRAINT usuarios_email_key UNIQUE (email);


--
-- Name: usuarios usuarios_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.usuarios
    ADD CONSTRAINT usuarios_pkey PRIMARY KEY (id);


--
-- Name: idx_abogados_oficina_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_abogados_oficina_id ON public.abogados USING btree (oficina_id);


--
-- Name: idx_auditoria_documentos_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auditoria_documentos_caso ON public.auditoria_documentos USING btree (caso_id);


--
-- Name: idx_auditoria_documentos_documento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_auditoria_documentos_documento ON public.auditoria_documentos USING btree (documento_id);


--
-- Name: idx_bloqueos_horario_abogado_fechas; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bloqueos_horario_abogado_fechas ON public.bloqueos_horario USING btree (abogado_id, fecha_inicio, fecha_fin);


--
-- Name: idx_caso_actuaciones_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_caso_actuaciones_caso ON public.caso_actuaciones USING btree (caso_id);


--
-- Name: idx_caso_documentos_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_caso_documentos_caso ON public.caso_documentos USING btree (caso_id);


--
-- Name: idx_casos_abogado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casos_abogado ON public.casos USING btree (abogado_id);


--
-- Name: idx_casos_cliente; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casos_cliente ON public.casos USING btree (cliente_id);


--
-- Name: idx_casos_estado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_casos_estado ON public.casos USING btree (estado);


--
-- Name: idx_citas_abogado_fecha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_abogado_fecha ON public.citas USING btree (abogado_id, fecha);


--
-- Name: idx_citas_abogado_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_abogado_id ON public.citas USING btree (abogado_id);


--
-- Name: idx_citas_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_caso ON public.citas USING btree (caso_id);


--
-- Name: idx_citas_cliente_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_cliente_id ON public.citas USING btree (cliente_id);


--
-- Name: idx_citas_estado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_estado ON public.citas USING btree (estado);


--
-- Name: idx_citas_fecha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_fecha ON public.citas USING btree (fecha);


--
-- Name: idx_citas_origen; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_citas_origen ON public.citas USING btree (origen);


--
-- Name: idx_clientes_abogado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clientes_abogado ON public.clientes USING btree (abogado_id);


--
-- Name: idx_clientes_ci; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clientes_ci ON public.clientes USING btree (ci) WHERE (ci IS NOT NULL);


--
-- Name: idx_ia_analisis_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_analisis_caso ON public.ia_analisis USING btree (caso_id, created_at DESC);


--
-- Name: idx_ia_analisis_documento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_analisis_documento ON public.ia_analisis USING btree (documento_id, created_at DESC);


--
-- Name: idx_ia_analisis_tarea; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_analisis_tarea ON public.ia_analisis USING btree (tarea_id);


--
-- Name: idx_ia_auditoria_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_auditoria_caso ON public.ia_auditoria USING btree (caso_id);


--
-- Name: idx_ia_auditoria_fecha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_auditoria_fecha ON public.ia_auditoria USING btree (fecha);


--
-- Name: idx_ia_auditoria_tarea; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_auditoria_tarea ON public.ia_auditoria USING btree (tarea_id);


--
-- Name: idx_ia_auditoria_usuario_fecha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_auditoria_usuario_fecha ON public.ia_auditoria USING btree (usuario_id, fecha);


--
-- Name: idx_ia_borradores_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_borradores_caso ON public.ia_borradores USING btree (caso_id, created_at DESC);


--
-- Name: idx_ia_conv_abogado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_conv_abogado ON public.ia_conversaciones USING btree (abogado_id, updated_at DESC);


--
-- Name: idx_ia_conv_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_conv_caso ON public.ia_conversaciones USING btree (caso_id);


--
-- Name: idx_ia_flujos_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_flujos_caso ON public.ia_flujos USING btree (caso_id, created_at DESC);


--
-- Name: idx_ia_flujos_tarea; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_flujos_tarea ON public.ia_flujos USING btree (tarea_actual_id);


--
-- Name: idx_ia_flujos_usuario_estado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_flujos_usuario_estado ON public.ia_flujos USING btree (creado_por_usuario_id, estado);


--
-- Name: idx_ia_mensajes_conv; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_mensajes_conv ON public.ia_mensajes USING btree (conversacion_id, created_at);


--
-- Name: idx_ia_revisiones_borrador; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_revisiones_borrador ON public.ia_revisiones USING btree (borrador_id, created_at DESC);


--
-- Name: idx_ia_revisiones_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_revisiones_caso ON public.ia_revisiones USING btree (caso_id, created_at DESC);


--
-- Name: idx_ia_revisiones_documento; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_revisiones_documento ON public.ia_revisiones USING btree (documento_id, created_at DESC);


--
-- Name: idx_ia_revisiones_tarea; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_revisiones_tarea ON public.ia_revisiones USING btree (tarea_id);


--
-- Name: idx_ia_tareas_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_tareas_caso ON public.ia_tareas USING btree (caso_id, created_at DESC);


--
-- Name: idx_ia_tareas_cola; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_tareas_cola ON public.ia_tareas USING btree (estado, created_at);


--
-- Name: idx_ia_tareas_conversacion; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_tareas_conversacion ON public.ia_tareas USING btree (conversacion_id);


--
-- Name: idx_ia_tareas_usuario_estado; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_ia_tareas_usuario_estado ON public.ia_tareas USING btree (creado_por_usuario_id, estado);


--
-- Name: idx_norma_articulos_busqueda; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_norma_articulos_busqueda ON public.norma_articulos USING gin (busqueda);


--
-- Name: idx_notificaciones_cita_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_notificaciones_cita_id ON public.notificaciones USING btree (cita_id);


--
-- Name: idx_pagos_fecha; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pagos_fecha ON public.pagos_suscripcion USING btree (pagado_el);


--
-- Name: idx_pagos_usuario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_pagos_usuario ON public.pagos_suscripcion USING btree (usuario_id, created_at DESC);


--
-- Name: idx_suscripciones_plan; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suscripciones_plan ON public.suscripciones USING btree (plan_id);


--
-- Name: idx_suscripciones_vence; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_suscripciones_vence ON public.suscripciones USING btree (vence_el);


--
-- Name: idx_tipos_caso_area_derecho_id; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_tipos_caso_area_derecho_id ON public.tipos_caso USING btree (area_derecho_id);


--
-- Name: ix_eventos_cuenta_usuario; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX ix_eventos_cuenta_usuario ON public.eventos_cuenta USING btree (usuario_id, fecha DESC);


--
-- Name: uq_caso_documentos_caso_hash; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_caso_documentos_caso_hash ON public.caso_documentos USING btree (caso_id, hash_sha256);


--
-- Name: ux_ia_analisis_en_curso_documento; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_analisis_en_curso_documento ON public.ia_analisis USING btree (documento_id) WHERE ((estado)::text = 'en_curso'::text);


--
-- Name: ux_ia_analisis_flujo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_analisis_flujo ON public.ia_analisis USING btree (flujo_id) WHERE (flujo_id IS NOT NULL);


--
-- Name: ux_ia_auditoria_ver_resultado; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_auditoria_ver_resultado ON public.ia_auditoria USING btree (tarea_id, usuario_id) WHERE ((resultado)::text = 'ver_resultado_ia'::text);


--
-- Name: ux_ia_borradores_aprobado_flujo; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_borradores_aprobado_flujo ON public.ia_borradores USING btree (flujo_id) WHERE ((estado)::text = 'aprobado'::text);


--
-- Name: ux_ia_flujos_en_curso_caso; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_flujos_en_curso_caso ON public.ia_flujos USING btree (caso_id) WHERE ((estado)::text = 'en_curso'::text);


--
-- Name: ux_ia_mensajes_procesando; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_mensajes_procesando ON public.ia_mensajes USING btree (conversacion_id) WHERE ((estado)::text = 'procesando'::text);


--
-- Name: ux_ia_revisiones_en_curso_borrador; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_revisiones_en_curso_borrador ON public.ia_revisiones USING btree (borrador_id) WHERE (((estado)::text = 'en_curso'::text) AND (borrador_id IS NOT NULL));


--
-- Name: ux_ia_revisiones_en_curso_documento; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_revisiones_en_curso_documento ON public.ia_revisiones USING btree (documento_id) WHERE (((estado)::text = 'en_curso'::text) AND (documento_id IS NOT NULL));


--
-- Name: ux_ia_tareas_flujo_paso; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_ia_tareas_flujo_paso ON public.ia_tareas USING btree (flujo_id, agente, flujo_vuelta) WHERE (flujo_id IS NOT NULL);


--
-- Name: ux_planes_nombre; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX ux_planes_nombre ON public.planes USING btree (lower((nombre)::text));


--
-- Name: abogados abogados_oficina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abogados
    ADD CONSTRAINT abogados_oficina_id_fkey FOREIGN KEY (oficina_id) REFERENCES public.oficinas(id) ON DELETE SET NULL;


--
-- Name: abogados abogados_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.abogados
    ADD CONSTRAINT abogados_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: aceptaciones_legales aceptaciones_legales_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.aceptaciones_legales
    ADD CONSTRAINT aceptaciones_legales_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE CASCADE;


--
-- Name: anonimizaciones anonimizaciones_documento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anonimizaciones
    ADD CONSTRAINT anonimizaciones_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES public.caso_documentos(id) ON DELETE CASCADE;


--
-- Name: anonimizaciones anonimizaciones_revisado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.anonimizaciones
    ADD CONSTRAINT anonimizaciones_revisado_por_usuario_id_fkey FOREIGN KEY (revisado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: auditoria_documentos auditoria_documentos_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.auditoria_documentos
    ADD CONSTRAINT auditoria_documentos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: avisos_vencimiento avisos_vencimiento_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.avisos_vencimiento
    ADD CONSTRAINT avisos_vencimiento_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE CASCADE;


--
-- Name: bloqueos_horario bloqueos_horario_abogado_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bloqueos_horario
    ADD CONSTRAINT bloqueos_horario_abogado_id_fkey FOREIGN KEY (abogado_id) REFERENCES public.abogados(id) ON DELETE CASCADE;


--
-- Name: caso_actuaciones caso_actuaciones_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_actuaciones
    ADD CONSTRAINT caso_actuaciones_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: caso_actuaciones caso_actuaciones_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_actuaciones
    ADD CONSTRAINT caso_actuaciones_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: caso_documentos caso_documentos_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_documentos
    ADD CONSTRAINT caso_documentos_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: caso_documentos caso_documentos_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_documentos
    ADD CONSTRAINT caso_documentos_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: caso_seudonimos caso_seudonimos_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.caso_seudonimos
    ADD CONSTRAINT caso_seudonimos_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: casos casos_abogado_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_abogado_id_fkey FOREIGN KEY (abogado_id) REFERENCES public.abogados(id) ON DELETE RESTRICT;


--
-- Name: casos casos_area_derecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_area_derecho_id_fkey FOREIGN KEY (area_derecho_id) REFERENCES public.areas_derecho(id) ON DELETE SET NULL;


--
-- Name: casos casos_cita_origen_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_cita_origen_id_fkey FOREIGN KEY (cita_origen_id) REFERENCES public.citas(id) ON DELETE SET NULL;


--
-- Name: casos casos_cliente_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE CASCADE;


--
-- Name: casos casos_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: casos casos_ia_consentimiento_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_ia_consentimiento_por_fkey FOREIGN KEY (ia_consentimiento_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: casos casos_tipo_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.casos
    ADD CONSTRAINT casos_tipo_caso_id_fkey FOREIGN KEY (tipo_caso_id) REFERENCES public.tipos_caso(id) ON DELETE SET NULL;


--
-- Name: citas citas_abogado_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_abogado_id_fkey FOREIGN KEY (abogado_id) REFERENCES public.abogados(id) ON DELETE CASCADE;


--
-- Name: citas citas_area_derecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_area_derecho_id_fkey FOREIGN KEY (area_derecho_id) REFERENCES public.areas_derecho(id) ON DELETE CASCADE;


--
-- Name: citas citas_cancelada_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_cancelada_por_usuario_id_fkey FOREIGN KEY (cancelada_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: citas citas_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE SET NULL;


--
-- Name: citas citas_cliente_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_cliente_id_fkey FOREIGN KEY (cliente_id) REFERENCES public.clientes(id) ON DELETE CASCADE;


--
-- Name: citas citas_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: citas citas_oficina_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_oficina_id_fkey FOREIGN KEY (oficina_id) REFERENCES public.oficinas(id) ON DELETE CASCADE;


--
-- Name: citas citas_tipo_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_tipo_caso_id_fkey FOREIGN KEY (tipo_caso_id) REFERENCES public.tipos_caso(id) ON DELETE CASCADE;


--
-- Name: citas citas_tipo_cita_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.citas
    ADD CONSTRAINT citas_tipo_cita_id_fkey FOREIGN KEY (tipo_cita_id) REFERENCES public.tipos_cita(id) ON DELETE CASCADE;


--
-- Name: clientes clientes_abogado_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.clientes
    ADD CONSTRAINT clientes_abogado_id_fkey FOREIGN KEY (abogado_id) REFERENCES public.abogados(id) ON DELETE SET NULL;


--
-- Name: dos_pasos dos_pasos_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.dos_pasos
    ADD CONSTRAINT dos_pasos_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE CASCADE;


--
-- Name: eventos_cuenta eventos_cuenta_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.eventos_cuenta
    ADD CONSTRAINT eventos_cuenta_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_analisis ia_analisis_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_analisis ia_analisis_creado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_analisis ia_analisis_documento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES public.caso_documentos(id) ON DELETE CASCADE;


--
-- Name: ia_analisis ia_analisis_flujo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_flujo_id_fkey FOREIGN KEY (flujo_id) REFERENCES public.ia_flujos(id) ON DELETE SET NULL;


--
-- Name: ia_analisis ia_analisis_tarea_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_analisis
    ADD CONSTRAINT ia_analisis_tarea_id_fkey FOREIGN KEY (tarea_id) REFERENCES public.ia_tareas(id) ON DELETE SET NULL;


--
-- Name: ia_auditoria ia_auditoria_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_auditoria
    ADD CONSTRAINT ia_auditoria_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_borradores ia_borradores_aprobado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_aprobado_por_fkey FOREIGN KEY (aprobado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_borradores ia_borradores_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_borradores ia_borradores_creado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_borradores ia_borradores_flujo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_borradores
    ADD CONSTRAINT ia_borradores_flujo_id_fkey FOREIGN KEY (flujo_id) REFERENCES public.ia_flujos(id) ON DELETE CASCADE;


--
-- Name: ia_conversaciones ia_conversaciones_abogado_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_conversaciones
    ADD CONSTRAINT ia_conversaciones_abogado_id_fkey FOREIGN KEY (abogado_id) REFERENCES public.abogados(id) ON DELETE CASCADE;


--
-- Name: ia_conversaciones ia_conversaciones_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_conversaciones
    ADD CONSTRAINT ia_conversaciones_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_conversaciones ia_conversaciones_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_conversaciones
    ADD CONSTRAINT ia_conversaciones_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_flujos ia_flujos_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_flujos
    ADD CONSTRAINT ia_flujos_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_flujos ia_flujos_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_flujos
    ADD CONSTRAINT ia_flujos_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_mensajes ia_mensajes_conversacion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_mensajes
    ADD CONSTRAINT ia_mensajes_conversacion_id_fkey FOREIGN KEY (conversacion_id) REFERENCES public.ia_conversaciones(id) ON DELETE CASCADE;


--
-- Name: ia_mensajes ia_mensajes_tarea_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_mensajes
    ADD CONSTRAINT ia_mensajes_tarea_id_fkey FOREIGN KEY (tarea_id) REFERENCES public.ia_tareas(id) ON DELETE SET NULL;


--
-- Name: ia_revisiones ia_revisiones_borrador_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_borrador_id_fkey FOREIGN KEY (borrador_id) REFERENCES public.ia_borradores(id) ON DELETE CASCADE;


--
-- Name: ia_revisiones ia_revisiones_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_revisiones ia_revisiones_creado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_revisiones ia_revisiones_documento_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES public.caso_documentos(id) ON DELETE CASCADE;


--
-- Name: ia_revisiones ia_revisiones_tarea_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_revisiones
    ADD CONSTRAINT ia_revisiones_tarea_id_fkey FOREIGN KEY (tarea_id) REFERENCES public.ia_tareas(id) ON DELETE SET NULL;


--
-- Name: ia_tareas ia_tareas_caso_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_tareas
    ADD CONSTRAINT ia_tareas_caso_id_fkey FOREIGN KEY (caso_id) REFERENCES public.casos(id) ON DELETE CASCADE;


--
-- Name: ia_tareas ia_tareas_conversacion_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_tareas
    ADD CONSTRAINT ia_tareas_conversacion_id_fkey FOREIGN KEY (conversacion_id) REFERENCES public.ia_conversaciones(id) ON DELETE CASCADE;


--
-- Name: ia_tareas ia_tareas_creado_por_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_tareas
    ADD CONSTRAINT ia_tareas_creado_por_usuario_id_fkey FOREIGN KEY (creado_por_usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: ia_tareas ia_tareas_flujo_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.ia_tareas
    ADD CONSTRAINT ia_tareas_flujo_id_fkey FOREIGN KEY (flujo_id) REFERENCES public.ia_flujos(id) ON DELETE CASCADE;


--
-- Name: norma_articulos norma_articulos_norma_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.norma_articulos
    ADD CONSTRAINT norma_articulos_norma_id_fkey FOREIGN KEY (norma_id) REFERENCES public.normas(id) ON DELETE CASCADE;


--
-- Name: notificaciones notificaciones_cita_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.notificaciones
    ADD CONSTRAINT notificaciones_cita_id_fkey FOREIGN KEY (cita_id) REFERENCES public.citas(id) ON DELETE CASCADE;


--
-- Name: pagos_suscripcion pagos_suscripcion_anterior_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_anterior_plan_id_fkey FOREIGN KEY (anterior_plan_id) REFERENCES public.planes(id) ON DELETE RESTRICT;


--
-- Name: pagos_suscripcion pagos_suscripcion_anulado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: pagos_suscripcion pagos_suscripcion_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id) ON DELETE RESTRICT;


--
-- Name: pagos_suscripcion pagos_suscripcion_registrado_por_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_registrado_por_fkey FOREIGN KEY (registrado_por) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: pagos_suscripcion pagos_suscripcion_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.pagos_suscripcion
    ADD CONSTRAINT pagos_suscripcion_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE SET NULL;


--
-- Name: suscripciones suscripciones_plan_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suscripciones
    ADD CONSTRAINT suscripciones_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id) ON DELETE RESTRICT;


--
-- Name: suscripciones suscripciones_usuario_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.suscripciones
    ADD CONSTRAINT suscripciones_usuario_id_fkey FOREIGN KEY (usuario_id) REFERENCES public.usuarios(id) ON DELETE CASCADE;


--
-- Name: tipos_caso tipos_caso_area_derecho_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.tipos_caso
    ADD CONSTRAINT tipos_caso_area_derecho_id_fkey FOREIGN KEY (area_derecho_id) REFERENCES public.areas_derecho(id) ON DELETE CASCADE;


--
-- PostgreSQL database dump complete
--

-- ============================================================================
-- DATOS INICIALES
-- ============================================================================
SET search_path TO public;

-- Administrador inicial. La contraseña NO es utilizable ('!' no es un hash bcrypt): el login falla hasta que
-- `node scripts/seed-dev.js` le asigne ADMIN_PASSWORD_INICIAL (o una aleatoria). Mínimo de 10 caracteres.
INSERT INTO usuarios (nombre_completo, email, password, rol, activo)
VALUES ('Administrador', 'admin@bufete.com', '!sin-contrasena', 'admin', TRUE);

-- Catálogos
INSERT INTO public.areas_derecho (id, nombre, descripcion, color, activo, created_at, updated_at) VALUES ('d81b1329-9c5c-4a17-bfa1-9c9084bbc419', 'Derecho Familiar', 'Divorcios, custodia, pensiones alimenticias', '#FF6B6B', true, '2026-10-29 02:07:55.994221', '2026-10-29 02:07:55.994221');
INSERT INTO public.areas_derecho (id, nombre, descripcion, color, activo, created_at, updated_at) VALUES ('c96ae4ae-652d-4b75-83d1-f14dd4287aed', 'Derecho Civil', 'Contratos, propiedad, arrendamientos', '#4ECDC4', true, '2026-10-29 02:07:55.994221', '2026-10-29 02:07:55.994221');
INSERT INTO public.areas_derecho (id, nombre, descripcion, color, activo, created_at, updated_at) VALUES ('8ceccb33-da14-4fce-8491-5cbc7ca21ed0', 'Derecho Penal', 'Denuncias, defensa penal, querellas', '#FFE66D', true, '2026-10-29 02:07:55.994221', '2026-10-29 02:07:55.994221');
INSERT INTO public.areas_derecho (id, nombre, descripcion, color, activo, created_at, updated_at) VALUES ('e9ff88f0-3ba0-400e-b0b6-5de5b65ef390', 'Derecho Laboral', 'Despidos, liquidaciones, demandas laborales', '#95E1D3', true, '2026-10-29 02:07:55.994221', '2026-10-29 02:07:55.994221');
INSERT INTO public.oficinas (id, nombre, direccion, telefono, activo, created_at, updated_at) VALUES ('a440251a-3297-4fce-af86-f7af70338b6a', 'Oficina Principal', 'Av. Principal #123, La Paz', '2-2123456', true, '2026-10-29 02:07:55.99083', '2026-10-29 02:07:55.99083');
INSERT INTO public.oficinas (id, nombre, direccion, telefono, activo, created_at, updated_at) VALUES ('34e8c5ad-2242-48b5-b098-316cc52dab5d', 'Sucursal El Alto', 'Calle 16 de Julio #456, El Alto', '2-2987654', true, '2026-10-29 02:07:55.99083', '2026-10-29 02:07:55.99083');
INSERT INTO public.oficinas (id, nombre, direccion, telefono, activo, created_at, updated_at) VALUES ('c478b149-2ff2-4732-9ea4-f5547b23232c', 'Sucursal Zona Sur', 'Av. Montenegro #789, La Paz', '2-2456789', true, '2026-10-29 02:07:55.99083', '2026-10-29 02:07:55.99083');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('3e42239f-93f9-4ee4-a109-b75e575c1862', 'd81b1329-9c5c-4a17-bfa1-9c9084bbc419', 'Divorcio de Mutuo Acuerdo', 'Trámite voluntario de divorcio', true, '2026-10-29 03:35:45.148865', '2026-10-29 03:35:45.148865');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('3ad33138-0a06-4921-9ad0-089c4df853c7', 'd81b1329-9c5c-4a17-bfa1-9c9084bbc419', 'Pensión de Asistencia Familiar', 'Fijación de asistencia familiar', true, '2026-10-29 03:35:45.171959', '2026-10-29 03:35:45.171959');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('0b95d23e-44b9-44ff-a601-b88e495e4564', 'c96ae4ae-652d-4b75-83d1-f14dd4287aed', 'Incumplimiento de Contrato', 'Demandas por obligaciones contractuales', true, '2026-10-29 03:35:45.177493', '2026-10-29 03:35:45.177493');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('a3902e3f-3598-476a-9c83-f64160446c12', 'c96ae4ae-652d-4b75-83d1-f14dd4287aed', 'Saneamiento de Propiedad', 'Regularización de bienes inmuebles', true, '2026-10-29 03:35:45.183078', '2026-10-29 03:35:45.183078');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('5d247eb2-d176-4731-81e9-f356454abdfa', '8ceccb33-da14-4fce-8491-5cbc7ca21ed0', 'Defensa Penal General', 'Asistencia y patrocinio en procesos penales', true, '2026-10-29 03:35:45.188453', '2026-10-29 03:35:45.188453');
INSERT INTO public.tipos_caso (id, area_derecho_id, nombre, descripcion, activo, created_at, updated_at) VALUES ('f2bfddee-b094-4a07-84be-2cb1a497a817', 'e9ff88f0-3ba0-400e-b0b6-5de5b65ef390', 'Cobro de Beneficios Sociales', 'Liquidación de desahucios y beneficios', true, '2026-10-29 03:35:45.193774', '2026-10-29 03:35:45.193774');
INSERT INTO public.tipos_cita (id, nombre, descripcion, duracion_estimada_minutos, activo, created_at, updated_at) VALUES ('1e4dded4-c571-414a-a653-2e954aedd961', 'Consulta Inicial', 'Primera consulta con el cliente', 30, true, '2026-10-29 02:07:55.997857', '2026-10-29 02:07:55.997857');
INSERT INTO public.tipos_cita (id, nombre, descripcion, duracion_estimada_minutos, activo, created_at, updated_at) VALUES ('a98ac9b0-a6dc-4abb-bca1-23cbfca4faa2', 'Audiencia', 'Asistencia a audiencia judicial', 120, true, '2026-10-29 02:07:55.997857', '2026-10-29 02:07:55.997857');
INSERT INTO public.tipos_cita (id, nombre, descripcion, duracion_estimada_minutos, activo, created_at, updated_at) VALUES ('f5be5e3d-aa6f-4920-a1e0-040c596150cf', 'Firma de Documentos', 'Firma de contratos y documentos legales', 30, true, '2026-10-29 02:07:55.997857', '2026-10-29 02:07:55.997857');
INSERT INTO public.tipos_cita (id, nombre, descripcion, duracion_estimada_minutos, activo, created_at, updated_at) VALUES ('da193cb3-b6fe-40fb-860b-9f2f2f4a4a9f', 'Seguimiento de Caso', 'Reunión de seguimiento del caso', 45, true, '2026-10-29 02:07:55.997857', '2026-10-29 02:07:55.997857');
INSERT INTO public.tipos_cita (id, nombre, descripcion, duracion_estimada_minutos, activo, created_at, updated_at) VALUES ('59d46d70-8b8d-4805-b93a-2bb4897bdb4d', 'Consulta Virtual', 'Consulta por videollamada', 30, true, '2026-10-29 02:07:55.997857', '2026-10-29 02:07:55.997857');

-- Planes de partida: nombre, precio y cupo se cambian desde la web (Suscripciones > Planes y precios)
INSERT INTO planes (nombre, precio_mensual, tokens_mes) VALUES ('Básico', 150.00, 300000), ('Profesional', 300.00, 1000000);

-- Migraciones ya incluidas en este esquema
INSERT INTO schema_migrations (nombre) VALUES
('001_casos.sql'),
('002_propiedad_abogado.sql'),
('003_documentos.sql'),
('004_anonimizacion.sql'),
('005_ia.sql'),
('006_normas.sql'),
('007_ia_ajustes.sql'),
('008_admision.sql'),
('009_redaccion.sql'),
('010_analisis.sql'),
('011_agente.sql'),
('012_revision_y_ficha.sql'),
('013_auditoria_mover.sql'),
('014_control_procesal.sql'),
('015_etapa_anterior.sql'),
('016_bloqueos.sql'),
('017_simplificar_campos.sql'),
('018_sesion_cierre_indices.sql'),
('019_canal_whatsapp.sql'),
('020_consentimiento_y_archivado.sql'),
('021_suscripciones.sql'),
('022_eventos_cuenta.sql'),
('023_dos_pasos.sql'),
('024_avisos_y_legal.sql');
