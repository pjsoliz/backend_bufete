/** Mensaje de la conversación. El contenido de un documento siempre va delimitado como dato. */
export interface MensajeLlm {
  rol: "user" | "assistant";
  contenido: string;
}

/** Subconjunto de JSON Schema que entiende el validador propio (`ia/validador-esquema.ts`). */
export type TipoJson = "object" | "array" | "string" | "number" | "integer" | "null";

export interface EsquemaJson {
  /** Un tipo o una unión de tipos (`["string", "null"]`). */
  type?: TipoJson | TipoJson[];
  /** Valores permitidos (cualquier tipo del esquema). */
  enum?: (string | number | null)[];
  minimum?: number;
  maximum?: number;
  required?: string[];
  properties?: Record<string, EsquemaJson>;
  items?: EsquemaJson;
  additionalProperties?: boolean;
  maxLength?: number;
  maxItems?: number;
  /** Indicación para el modelo (la validación la ignora). */
  description?: string;
}

export interface PeticionLlm {
  sistema: string;
  mensajes: MensajeLlm[];
  esquemaSalida: EsquemaJson;
  maxTokens: number;
  temperatura: number;
}

export interface RespuestaLlm {
  texto: string;
  tokensEntrada: number;
  tokensSalida: number;
  modelo: string;
}

/** Opciones de la llamada que no forman parte del prompt. */
export interface OpcionesLlm {
  /** Se activa al agotarse el tiempo: el proveedor debe dejar de trabajar. */
  signal?: AbortSignal;
  /** Solo pruebas: escenario simulado del proveedor falso (ok | fallo | lento | invalido | inventa | exigente). Un proveedor real lo ignora. */
  escenario?: string;
}

/** Códigos de tarea que un proveedor real puede indicar al fallar. */
export type CodigoErrorProveedor =
  | "error_proveedor"
  | "limite_proveedor"
  | "clave_invalida"
  | "salida_invalida"
  | "bloqueo_seguridad"
  | "respuesta_vacia"
  | "salida_truncada";

/** Fallo del proveedor (red, cuota, respuesta inválida del servicio...). Por defecto se reintenta. */
export class ErrorProveedor extends Error {
  constructor(
    mensaje = "Error del proveedor de IA",
    readonly codigo: CodigoErrorProveedor = "error_proveedor",
    readonly reintentable = true,
    /** Espera pedida por el proveedor antes de reintentar (p. ej. Retry-After de un 429). */
    readonly esperaMs?: number,
    /** Tokens reales consumidos por la llamada fallida, si el proveedor los informó. */
    readonly uso?: { tokensEntrada: number; tokensSalida: number },
  ) {
    super(mensaje);
    this.name = "ErrorProveedor";
  }
}

/** Interfaz que todo proveedor de IA implementa. Las claves viven solo en `.env`. */
export interface LlmProvider {
  readonly nombre: string;
  generar(peticion: PeticionLlm, opciones?: OpcionesLlm): Promise<RespuestaLlm>;
}

/** Token de inyección del proveedor configurado. */
export const LLM_PROVIDER = Symbol("LLM_PROVIDER");
