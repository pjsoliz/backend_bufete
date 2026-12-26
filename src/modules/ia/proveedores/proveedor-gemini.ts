import { GEMINI_TIMEOUT_DEFECTO_MS } from "../ia-config";
import {
  CodigoErrorProveedor,
  ErrorProveedor,
  EsquemaJson,
  LlmProvider,
  OpcionesLlm,
  PeticionLlm,
  RespuestaLlm,
} from "./llm-provider";

export { GEMINI_TIMEOUT_DEFECTO_MS };
export const GEMINI_MODELO_DEFECTO = "gemini-2.5-flash";
/** Modelo al que se pasa si el principal responde 503 (alta demanda, frecuente en el nivel gratuito). */
export const GEMINI_MODELO_RESPALDO_DEFECTO = "gemini-flash-lite-latest";
/** Presupuesto de razonamiento por defecto: 0 = sin razonamiento (más rápido y barato). */
export const GEMINI_PRESUPUESTO_DEFECTO = 0;
/** Mínimo que se usa si el modelo rechaza 0 (los modelos que no pueden desactivar el razonamiento). */
export const GEMINI_PRESUPUESTO_MINIMO = 128;
const GEMINI_BASE = "https://generativelanguage.googleapis.com/v1beta/models";
const TEMPERATURA_MAX = 0.3;
const MODELO_VALIDO = /^[A-Za-z0-9._-]{1,80}$/;
/** Motivos de fin en que Gemini no entrega la respuesta por sus filtros. */
const MOTIVOS_BLOQUEO = ["SAFETY", "RECITATION", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "IMAGE_SAFETY"];
/** Tope de la espera pedida por Retry-After que se respeta (el tope total de la tarea la acota además). */
const RETRY_AFTER_MAX_MS = 60_000;

export interface OpcionesGemini {
  apiKey: string;
  modelo: string;
  /** Modelo alternativo ante 503; vacío = sin respaldo (GEMINI_MODELO_RESPALDO). */
  modeloRespaldo?: string;
  timeoutMs: number;
  /** Tokens de razonamiento permitidos (GEMINI_PRESUPUESTO_RAZONAMIENTO). */
  presupuestoRazonamiento?: number;
}

interface UsoGemini {
  promptTokenCount?: number;
  candidatesTokenCount?: number;
  thoughtsTokenCount?: number;
}

interface RespuestaGemini {
  candidates?: { content?: { parts?: { text?: string; thought?: boolean }[] }; finishReason?: string }[];
  promptFeedback?: { blockReason?: string };
  usageMetadata?: UsoGemini;
  modelVersion?: string;
}

function esObjeto(valor: unknown): valor is EsquemaJson {
  return typeof valor === "object" && valor !== null && !Array.isArray(valor);
}

/** Restricciones que Gemini convierte en demasiados estados (HTTP 400): se quitan solo de lo que se envía. */
const CLAVES_OMITIDAS = new Set(["maxLength", "minLength", "maxItems", "minItems", "pattern", "format", "$schema", "$id"]);

/** Los límites que no se pueden enviar como restricción, dichos en palabras para que el modelo los respete. */
function limitesEnPalabras(esquema: EsquemaJson): string | undefined {
  const limites: string[] = [];
  if (typeof esquema.maxLength === "number") limites.push(`Máximo ${esquema.maxLength} caracteres.`);
  if (typeof esquema.maxItems === "number") limites.push(`Máximo ${esquema.maxItems} elementos.`);
  return limites.length > 0 ? limites.join(" ") : undefined;
}

/**
 * Copia del esquema con los límites de longitud y cantidad pasados a `description`. Gemini se guía por tipos, enums y
 * campos obligatorios; la validación completa la hace después la cola con el esquema original.
 */
export function esquemaParaGemini(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map((v) => esquemaParaGemini(v));
  if (!esObjeto(valor)) return valor;
  const copia: EsquemaJson = {};
  for (const [clave, v] of Object.entries(valor)) {
    if (CLAVES_OMITIDAS.has(clave)) continue;
    copia[clave] = esquemaParaGemini(v);
  }
  const limites = limitesEnPalabras(valor);
  if (limites) copia.description = limites;
  return copia;
}

function usoDe(uso: UsoGemini | undefined): { tokensEntrada: number; tokensSalida: number } | undefined {
  if (!uso) return undefined;
  return {
    tokensEntrada: uso.promptTokenCount ?? 0,
    tokensSalida: (uso.candidatesTokenCount ?? 0) + (uso.thoughtsTokenCount ?? 0),
  };
}

/** `Retry-After` (segundos o fecha HTTP) en ms, acotado; undefined si no viene o no se entiende. */
export function esperaDeRetryAfter(valor: string | null): number | undefined {
  if (!valor) return undefined;
  const segundos = Number(valor);
  const ms = Number.isFinite(segundos) ? segundos * 1000 : Date.parse(valor) - Date.now();
  if (!Number.isFinite(ms) || ms < 0) return undefined;
  return Math.min(ms, RETRY_AFTER_MAX_MS);
}

/** Traduce un estado HTTP de Gemini a un fallo de tarea. Nunca incluye el contenido de la respuesta. */
export function errorPorEstado(estado: number, esperaMs?: number, cuotaDiaria = false): ErrorProveedor {
  if (estado === 429) {
    if (cuotaDiaria) return new ErrorProveedor("Gemini: cuota diaria agotada", "limite_proveedor", false);
    return new ErrorProveedor("Gemini: límite del proveedor", "limite_proveedor", true, esperaMs);
  }
  if (estado === 401 || estado === 403) return new ErrorProveedor("Gemini: clave inválida o sin permiso", "clave_invalida", false);
  if (estado === 400 || estado === 404) return new ErrorProveedor("Gemini: petición inválida", "salida_invalida", false);
  return new ErrorProveedor(`Gemini: fallo temporal (HTTP ${estado})`, "error_proveedor", true);
}

/**
 * Proveedor Google Gemini (REST `generateContent`, `fetch` nativo). La clave viaja solo en la cabecera
 * `x-goog-api-key`. Nunca registra el texto enviado ni el recibido. Recibe únicamente lo que ya pasó por la guardia
 * de anonimización. Ignora el escenario de prueba.
 */
export class ProveedorGemini implements LlmProvider {
  readonly nombre = "gemini";
  /** Se activa si el modelo rechazó presupuesto 0: desde entonces se usa el mínimo sin probar de nuevo. */
  private usarPresupuestoMinimo = false;

  constructor(private readonly opciones: OpcionesGemini) {
    if (!MODELO_VALIDO.test(opciones.modelo)) throw new Error("GEMINI_MODELO tiene un formato no válido");
    if (opciones.modeloRespaldo && !MODELO_VALIDO.test(opciones.modeloRespaldo)) {
      throw new Error("GEMINI_MODELO_RESPALDO tiene un formato no válido");
    }
  }

  private enviar(peticion: PeticionLlm, presupuesto: number, signal: AbortSignal, modelo: string): Promise<Response> {
    const { apiKey } = this.opciones;
    const generationConfig: Record<string, unknown> = {
      // La que pide el agente, con tope: salidas JSON estables.
      temperature: Math.min(Math.max(peticion.temperatura, 0), TEMPERATURA_MAX),
      // El razonamiento consume tokens de salida: se suma al máximo del agente para no truncar la respuesta.
      maxOutputTokens: peticion.maxTokens + presupuesto,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingBudget: presupuesto },
    };
    // Los esquemas del proyecto usan unión de tipos y additionalProperties: los admite `responseJsonSchema`.
    // Si no hay un esquema utilizable, solo se pide JSON y la validación propia rechaza lo inválido.
    if (esObjeto(peticion.esquemaSalida) && Object.keys(peticion.esquemaSalida).length > 0) {
      generationConfig.responseJsonSchema = esquemaParaGemini(peticion.esquemaSalida);
    }
    const cuerpo = {
      systemInstruction: { parts: [{ text: peticion.sistema }] },
      contents: peticion.mensajes.map((m) => ({
        role: m.rol === "assistant" ? "model" : "user",
        parts: [{ text: m.contenido }],
      })),
      generationConfig,
    };
    return fetch(`${GEMINI_BASE}/${encodeURIComponent(modelo)}:generateContent`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
      body: JSON.stringify(cuerpo),
      signal,
    });
  }

  async generar(peticion: PeticionLlm, opciones: OpcionesLlm = {}): Promise<RespuestaLlm> {
    const { timeoutMs } = this.opciones;
    let modelo = this.opciones.modelo;
    const control = new AbortController();
    const temporizador = setTimeout(() => control.abort(), timeoutMs);
    const alAbortar = (): void => control.abort();
    if (opciones.signal?.aborted) control.abort();
    opciones.signal?.addEventListener("abort", alAbortar, { once: true });

    try {
      const configurado = Math.max(0, this.opciones.presupuestoRazonamiento ?? GEMINI_PRESUPUESTO_DEFECTO);
      let presupuesto = this.usarPresupuestoMinimo ? Math.max(configurado, GEMINI_PRESUPUESTO_MINIMO) : configurado;

      let respuesta: Response;
      try {
        respuesta = await this.enviar(peticion, presupuesto, control.signal, modelo);
        // Modelo saturado (503): se prueba una vez con el de respaldo, si está configurado y es distinto.
        const respaldo = this.opciones.modeloRespaldo;
        if (respuesta.status === 503 && respaldo && respaldo !== modelo) {
          await respuesta.body?.cancel().catch(() => undefined);
          modelo = respaldo;
          respuesta = await this.enviar(peticion, presupuesto, control.signal, modelo);
        }
        // Algunos modelos no admiten desactivar el razonamiento (400): se repite una vez con el mínimo.
        if (respuesta.status === 400 && presupuesto === 0) {
          await respuesta.body?.cancel().catch(() => undefined);
          presupuesto = GEMINI_PRESUPUESTO_MINIMO;
          this.usarPresupuestoMinimo = true;
          respuesta = await this.enviar(peticion, presupuesto, control.signal, modelo);
        }
      } catch {
        throw new ErrorProveedor("Gemini: sin respuesta (red o tiempo agotado)", "error_proveedor", true);
      }

      if (!respuesta.ok) {
        let cuotaDiaria = false;
        if (respuesta.status === 429) {
          // Solo se inspecciona para distinguir la cuota diaria; el contenido nunca se guarda ni se registra.
          const detalle = await respuesta.text().catch(() => "");
          cuotaDiaria = /PerDay|per day|daily/i.test(detalle);
        } else {
          await respuesta.body?.cancel().catch(() => undefined);
        }
        throw errorPorEstado(respuesta.status, esperaDeRetryAfter(respuesta.headers.get("retry-after")), cuotaDiaria);
      }
      let datos: RespuestaGemini;
      try {
        datos = (await respuesta.json()) as RespuestaGemini;
      } catch {
        throw new ErrorProveedor("Gemini: respuesta ilegible", "error_proveedor", true);
      }
      const uso = usoDe(datos.usageMetadata);
      const falla = (mensaje: string, codigo: CodigoErrorProveedor): ErrorProveedor =>
        new ErrorProveedor(mensaje, codigo, false, undefined, uso);

      if (datos.promptFeedback?.blockReason) throw falla("Gemini: bloqueado por seguridad", "bloqueo_seguridad");
      const candidato = datos.candidates?.[0];
      const motivo = candidato?.finishReason;
      if (motivo && MOTIVOS_BLOQUEO.includes(motivo)) throw falla("Gemini: bloqueado por seguridad", "bloqueo_seguridad");
      // Un JSON cortado no es utilizable y reintentar con el mismo límite daría lo mismo.
      if (motivo === "MAX_TOKENS") throw falla("Gemini: la salida llegó al límite de tokens", "salida_truncada");
      const texto = (candidato?.content?.parts ?? [])
        .filter((p) => !p.thought && typeof p.text === "string")
        .map((p) => p.text as string)
        .join("");
      if (texto.trim().length === 0) throw falla("Gemini: respuesta vacía", "respuesta_vacia");
      // OTHER y LANGUAGE con texto: la respuesta no es fiable.
      if (motivo === "OTHER" || motivo === "LANGUAGE") throw falla("Gemini: finalización anómala", "salida_invalida");
      return {
        texto,
        tokensEntrada: uso?.tokensEntrada ?? 0,
        tokensSalida: uso?.tokensSalida ?? 0,
        modelo: datos.modelVersion ?? modelo,
      };
    } finally {
      clearTimeout(temporizador);
      opciones.signal?.removeEventListener("abort", alAbortar);
    }
  }
}

export type { CodigoErrorProveedor };
