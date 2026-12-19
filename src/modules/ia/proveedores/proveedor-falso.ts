import { FORMA_SEUDONIMO } from "../../anonimizacion/motor/tipos";
import {
  ErrorProveedor,
  LlmProvider,
  OpcionesLlm,
  PeticionLlm,
  RespuestaLlm,
} from "./llm-provider";
import { admisionFalsa } from "./salida-admision-falsa";
import { analistaFalso } from "./salida-analisis-falsa";
import { especialistaFalso, recepcionistaFalsa } from "./salida-chat-falsa";
import { revisorFalso } from "./salida-revision-falsa";
import { contraparteFalsa, juezFalso, redactorFalso } from "./salida-redaccion-falsa";

export const ESCENARIOS_FALSO = ["ok", "fallo", "lento", "invalido", "inventa", "exigente"] as const;
export type EscenarioFalso = (typeof ESCENARIOS_FALSO)[number];

export function esEscenarioFalso(valor: unknown): valor is EscenarioFalso {
  return typeof valor === "string" && (ESCENARIOS_FALSO as readonly string[]).includes(valor);
}

const SEUDONIMO = new RegExp(`\\[${FORMA_SEUDONIMO}\\]`, "g");
const PERSONA = /\[PERSONA_\d{1,9}\]/g;
const FECHA = /\[FECHA_\d{1,9} \(\d{4}\)\]/g;
const DOCUMENTO = /<(documento_[0-9a-f]{8})>([\s\S]*?)<\/\1>/g;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

/** Espera `ms` o hasta que se active la señal; así «lento» nunca deja un temporizador colgado. */
function esperar(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise<void>((resolver) => {
    if (signal?.aborted) return resolver();
    const temporizador = setTimeout(resolver, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(temporizador);
        resolver();
      },
      { once: true },
    );
  });
}

function unicos(valores: string[]): string[] {
  return [...new Set(valores)];
}

/** Salida del agente `resumen` armada solo con el texto anonimizado recibido. */
function resumir(textoDocumentos: string, inventar: boolean): unknown {
  const oraciones = textoDocumentos
    .split(/(?<=[.!?])\s+/)
    .map((o) => o.replace(/\s+/g, " ").trim())
    .filter((o) => o.length > 0);
  const hechos = oraciones.slice(0, 3).map((o) => o.slice(0, 400));
  const partes = unicos(textoDocumentos.match(PERSONA) ?? [])
    .slice(0, 6)
    .map((nombre) => ({ rol: "interviniente", nombre }));
  if (inventar) partes.push({ rol: "interviniente", nombre: SEUDONIMO_INVENTADO });
  const fechasClave = unicos(textoDocumentos.match(FECHA) ?? [])
    .slice(0, 6)
    .map((fecha) => ({ fecha, descripcion: "Fecha mencionada en el documento" }));
  return {
    hechos,
    partes,
    pretension: "Pretensión no determinada (resultado de prueba del proveedor falso)",
    fechasClave,
  };
}

/** Salida mínima válida para un esquema desconocido (solo `required` y tipos simples). */
function desdeEsquema(esquema: PeticionLlm["esquemaSalida"]): unknown {
  const tipo = Array.isArray(esquema.type) ? esquema.type[0] : esquema.type;
  if (tipo === "array") return [];
  if (tipo === "string") return "";
  if (tipo === "number" || tipo === "integer") return esquema.minimum ?? 0;
  if (tipo === "null") return null;
  const salida: Record<string, unknown> = {};
  for (const clave of esquema.required ?? []) {
    salida[clave] = esquema.properties?.[clave] ? desdeEsquema(esquema.properties[clave]) : "";
  }
  return salida;
}

/**
 * Proveedor de pruebas: determinista y sin red. Escenarios (`IA_FALSO_ESCENARIO`, leída en cada llamada, o la
 * opción `escenario` de la tarea): `ok`, `fallo` (error del proveedor), `lento` (no responde hasta que se agote
 * el tiempo), `invalido` (JSON que no cumple el esquema) e `inventa` (un resultado válido que menciona un
 * seudónimo que no se envió, para probar que no se rehidrata).
 */
export class ProveedorFalso implements LlmProvider {
  readonly nombre = "falso";

  async generar(peticion: PeticionLlm, opciones: OpcionesLlm = {}): Promise<RespuestaLlm> {
    const delEntorno = process.env.IA_FALSO_ESCENARIO;
    const escenario: EscenarioFalso = esEscenarioFalso(opciones.escenario)
      ? opciones.escenario
      : esEscenarioFalso(delEntorno)
        ? delEntorno
        : "ok";

    if (escenario === "fallo") throw new ErrorProveedor("Fallo simulado del proveedor falso");
    if (escenario === "lento") {
      await esperar(10 * 60_000, opciones.signal);
      throw new ErrorProveedor("Respuesta lenta simulada");
    }

    const entrada = [peticion.sistema, ...peticion.mensajes.map((m) => m.contenido)].join("\n");
    let texto: string;
    if (escenario === "invalido") {
      texto = JSON.stringify({ resultado: "no cumple el esquema" });
    } else {
      const documentos = peticion.mensajes
        .flatMap((m) => [...m.contenido.matchAll(DOCUMENTO)].map((x) => x[2]))
        .join("\n");
      const props = peticion.esquemaSalida.properties ?? {};
      const mensajeUsuario = peticion.mensajes.map((m) => m.contenido).join("\n");
      const inventar = escenario === "inventa";
      // El agente se reconoce por la forma de su esquema de salida.
      const salida =
        "especialidad" in props && "intencion" in props
          ? recepcionistaFalsa(mensajeUsuario)
          : "respuesta" in props && "accionSugerida" in props
            ? especialistaFalso(mensajeUsuario, inventar)
            : "hallazgos" in props && "veredicto" in props
              ? revisorFalso(mensajeUsuario, inventar, escenario === "exigente")
            : "tipoProceso" in props && "camposFaltantes" in props
          ? admisionFalsa(documentos, inventar)
          : "tipoDocumento" in props && "perspectivas" in props
            ? analistaFalso(mensajeUsuario, inventar)
            : "secciones" in props && "petitorio" in props
            ? redactorFalso(mensajeUsuario, inventar)
            : "argumentos" in props && "debilidades" in props
              ? contraparteFalsa(mensajeUsuario)
              : "puntuaciones" in props && "correccionesObligatorias" in props
                ? juezFalso(mensajeUsuario, escenario === "exigente")
                : "hechos" in props && "partes" in props && "pretension" in props
                  ? resumir(documentos, inventar)
                  : desdeEsquema(peticion.esquemaSalida);
      texto = JSON.stringify(salida);
    }
    // Los seudónimos no cuentan como palabras reales; la estimación es solo orientativa (~4 caracteres por token).
    return {
      texto,
      tokensEntrada: Math.ceil(entrada.replace(SEUDONIMO, "x").length / 4),
      tokensSalida: Math.ceil(texto.length / 4),
      modelo: "falso-1",
    };
  }
}
