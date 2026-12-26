import { ArticuloRecuperado, CitaDeclarada } from "./redaccion-tipos";

/**
 * Formas de los datos del chat del módulo Agente (Fase 9) que comparten la cola de IA y el módulo `agente`.
 * Todo lo que viene de la IA o del contexto de una tarea es texto ANÓNIMO.
 */

export const ESPECIALIDADES_CLAVES = ["familia"] as const;
export const INTENCIONES = ["consulta", "analizar_documento", "redactar", "responder_documento", "admision"] as const;
/**
 * Acciones que el especialista puede sugerir (el abogado las lanza con un clic; la IA nunca ejecuta nada). Fase 10:
 * `revision_critica`, `dictamen`, `informe_cliente` y `estrategia_probatoria` (chips del chat).
 */
export const ACCIONES_SUGERIDAS = [
  "ninguna",
  "analizar_documento",
  "redactar",
  "admision",
  "revision_critica",
  "dictamen",
  "informe_cliente",
  "estrategia_probatoria",
] as const;
export const TIPOS_ESCRITO_CHAT = [
  "demanda",
  "contestacion",
  "memorial",
  "recurso",
  "otro",
  "conciliacion",
] as const;
export const CONFIANZAS = ["baja", "media", "alta"] as const;

export type AccionSugeridaTipo = (typeof ACCIONES_SUGERIDAS)[number];
export type Confianza = (typeof CONFIANZAS)[number];

/** Salida del agente `recepcionista`. */
export interface SalidaRecepcionista {
  especialidad: string;
  intencion: (typeof INTENCIONES)[number];
  motivo: string;
}

/** Salida de un especialista (`especialista_familia`) y contenido guardado en el mensaje del asistente. */
export interface SalidaEspecialista {
  respuesta: string;
  citas: CitaDeclarada[];
  fuentesNoVerificables: string[];
  faltantes: string[];
  accionSugerida: {
    tipo: AccionSugeridaTipo;
    tipoEscrito?: (typeof TIPOS_ESCRITO_CHAT)[number];
    puntosClave: string[];
  };
  confianza: Confianza;
}

/** Desarrollo de la respuesta que se pide por separado al modelo, para que no lo resuma («» si no corresponde). */
export interface ApartadosEspecialista {
  fundamento: string;
  tramite: string;
  prueba: string;
  riesgos: string;
  siguientePaso: string;
}

/** Salida del especialista tal como la entrega el modelo (desde la v5); se guarda ya unida en `respuesta`. */
export type SalidaEspecialistaIa = SalidaEspecialista & { apartados?: ApartadosEspecialista };

const TITULOS_APARTADO: [keyof ApartadosEspecialista, string][] = [
  ["fundamento", "Fundamento"],
  ["tramite", "Cómo se tramita"],
  ["prueba", "Requisitos y prueba"],
  ["riesgos", "Riesgos y puntos a cuidar"],
  ["siguientePaso", "Siguiente paso"],
];

/** Une la respuesta directa y los apartados con contenido en un solo texto con títulos numerados. */
export function unirApartados({ apartados, ...salida }: SalidaEspecialistaIa): SalidaEspecialista {
  const desarrollo = TITULOS_APARTADO.map(([clave, titulo]) => ({
    titulo,
    texto: typeof apartados?.[clave] === "string" ? apartados[clave].trim() : "",
  })).filter((x) => x.texto !== "");
  if (desarrollo.length === 0) return salida;
  const partes = [{ titulo: "Respuesta directa", texto: salida.respuesta.trim() }, ...desarrollo];
  return { ...salida, respuesta: partes.map((x, i) => `${i + 1}) ${x.titulo}\n${x.texto}`).join("\n\n") };
}

export interface MensajeContexto {
  rol: "abogado" | "asistente";
  /** Texto ANÓNIMO (el del abogado, tal como se guardó; el del asistente, sin seudónimos que no se enviaron). */
  texto: string;
}

/** Entrada anónima de una tarea de chat (recepcionista o especialista), guardada en `ia_tareas.contexto`. */
export interface ContextoChat {
  tipo: "chat";
  /** Clave de la especialidad (null para la recepcionista). */
  especialidad: string | null;
  /** Últimos mensajes anónimos; el último es la consulta actual del abogado. */
  historial: MensajeContexto[];
  /** Artículos del corpus (públicos) de las normas de la especialidad. */
  articulos: ArticuloRecuperado[];
  /** Tipo de proceso del catálogo si hay caso (público); si no, null. */
  tipoProceso: string | null;
  /** Documentos revisados que acompañan la consulta (la recepcionista no los ve: se pasan al especialista). */
  documentoIds: string[];
}

export function esContextoChat(v: unknown): v is ContextoChat {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    o.tipo === "chat" &&
    Array.isArray(o.historial) &&
    Array.isArray(o.articulos) &&
    Array.isArray(o.documentoIds) &&
    (o.especialidad === null || typeof o.especialidad === "string") &&
    (o.tipoProceso === null || typeof o.tipoProceso === "string")
  );
}

/** Texto de la salida del especialista que se busca por citas «Art. N de la Ley N» (respuesta y puntos clave). */
export function textoDeEspecialista(s: SalidaEspecialista): string {
  return [s.respuesta, ...s.accionSugerida.puntosClave, ...s.faltantes, ...s.fuentesNoVerificables].join("\n");
}

const esTexto = (v: unknown): v is string => typeof v === "string";
const esListaDeTextos = (v: unknown): v is string[] => Array.isArray(v) && v.every(esTexto);

/** ¿El resultado guardado de una tarea del especialista tiene la forma esperada? */
export function esSalidaEspecialista(v: unknown): v is SalidaEspecialista {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  const a = o.accionSugerida as Record<string, unknown> | null | undefined;
  return (
    esTexto(o.respuesta) &&
    Array.isArray(o.citas) &&
    o.citas.every((c) => c !== null && typeof c === "object" && esTexto((c as CitaDeclarada).norma) && esTexto((c as CitaDeclarada).articulo)) &&
    esListaDeTextos(o.fuentesNoVerificables) &&
    esListaDeTextos(o.faltantes) &&
    a !== null &&
    typeof a === "object" &&
    esTexto(a.tipo) &&
    esListaDeTextos(a.puntosClave) &&
    esTexto(o.confianza)
  );
}

export function esSalidaRecepcionista(v: unknown): v is SalidaRecepcionista {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return esTexto(o.especialidad) && esTexto(o.intencion) && esTexto(o.motivo);
}
