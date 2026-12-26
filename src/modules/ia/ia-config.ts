import { ConfigService } from "@nestjs/config";

export interface ConfigIa {
  proveedor: string;
  /** Tiempo máximo de UNA llamada al proveedor. */
  tiempoMaxMs: number;
  reintentos: number;
  topeDiarioTokens: number;
  topeDiarioTokensUsuario: number;
  /** Tareas que el servidor procesa a la vez (IA_TAREAS_SIMULTANEAS). */
  tareasSimultaneas: number;
  /** Tareas en cola o en proceso por usuario, y también sus borradores en redacción (IA_TAREAS_POR_USUARIO). */
  tareasPorUsuario: number;
  /** `x-ia-escenario` se acepta (y se respeta al procesar). */
  escenariosPermitidos: boolean;
}

/** Tiempo máximo TOTAL de una tarea (todas las llamadas y esperas entre reintentos). */
export const TOPE_TOTAL_TAREA_MS = 120_000;
/** Margen tras el tope total antes de que el barrido reencole una tarea que quedó en `procesando`. */
export const MARGEN_BARRIDO_MS = 60_000;
/** Máximo de caracteres de texto anonimizado enviados en una tarea. */
export const MAX_CARACTERES_TAREA = 200_000;
/** Tamaño máximo de la respuesta del proveedor que se intenta interpretar como JSON. */
export const MAX_CARACTERES_RESPUESTA = 200_000;

/** Tiempo máximo de UNA llamada a Gemini si no se define GEMINI_TIMEOUT_MS. */
export const GEMINI_TIMEOUT_DEFECTO_MS = 60_000;

export const ENTORNOS_DE_PRUEBA = ["development", "test"];

function entero(valor: unknown, defecto: number): number {
  if (valor === undefined || valor === null || valor === "") return defecto;
  const n = Number(valor);
  return Number.isInteger(n) && n >= 0 ? n : defecto;
}

/** Estimación de tokens de un texto (~4 caracteres por token). */
export function estimarTokens(caracteres: number): number {
  return Math.ceil(caracteres / 4);
}

/**
 * ¿La revisión automática de un documento cuenta como revisión? Solo con el proveedor falso o con IA_REVISION_AUTOMATICA=true:
 * con un proveedor real la anonimización la confirma siempre una persona.
 */
export function revisionAutomaticaPermitida(config: ConfigService): boolean {
  return leerConfigIa(config).proveedor === "falso" || config.get<string>("IA_REVISION_AUTOMATICA") === "true";
}

/**
 * ¿Hace falta la autorización del cliente registrada en el caso? Siempre con un proveedor real; con el falso nada sale del
 * servidor, así que solo si IA_EXIGIR_CONSENTIMIENTO=true (pruebas).
 */
export function consentimientoExigido(config: ConfigService): boolean {
  return leerConfigIa(config).proveedor !== "falso" || String(config.get("IA_EXIGIR_CONSENTIMIENTO")) === "true";
}

/** Lee la configuración de IA de `.env` (validada al arrancar en `config/env.validation.ts`). */
export function leerConfigIa(config: ConfigService): ConfigIa {
  const proveedor = config.get<string>("IA_PROVEEDOR");
  const nombre = proveedor && proveedor.trim() ? proveedor.trim() : "falso";
  const entorno = config.get<string>("NODE_ENV");
  const escenariosPermitidos =
    (nombre === "falso" && entorno !== undefined && ENTORNOS_DE_PRUEBA.includes(entorno)) ||
    String(config.get("IA_PERMITIR_ESCENARIOS")) === "true";
  return {
    proveedor: nombre,
    // Con Gemini, sin IA_TIEMPO_MAX_MS explícito, la espera por llamada sigue a GEMINI_TIMEOUT_MS (60 s por defecto).
    tiempoMaxMs: Math.max(1, entero(config.get("IA_TIEMPO_MAX_MS"), nombre === "gemini" ? entero(config.get("GEMINI_TIMEOUT_MS"), GEMINI_TIMEOUT_DEFECTO_MS) : 30_000)),
    reintentos: entero(config.get("IA_REINTENTOS"), 2),
    topeDiarioTokens: entero(config.get("IA_TOPE_DIARIO_TOKENS"), 200_000),
    topeDiarioTokensUsuario: entero(config.get("IA_TOPE_DIARIO_TOKENS_USUARIO"), 50_000),
    tareasSimultaneas: Math.max(1, entero(config.get("IA_TAREAS_SIMULTANEAS"), 4)),
    tareasPorUsuario: Math.max(1, entero(config.get("IA_TAREAS_POR_USUARIO"), 5)),
    escenariosPermitidos,
  };
}

/** Proveedores admitidos por ahora. */
export const PROVEEDORES_ADMITIDOS = ["falso", "gemini"];
