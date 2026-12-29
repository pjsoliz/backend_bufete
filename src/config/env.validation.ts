import { isAbsolute } from "node:path";
import { Logger } from "@nestjs/common";
import { DATOS_LEGALES } from "../modules/legal/legal.types";
import { leerClave } from "../modules/anonimizacion/cifrado";

const OBLIGATORIAS = [
  "DB_HOST",
  "DB_PORT",
  "DB_USERNAME",
  "DB_PASSWORD",
  "DB_DATABASE",
  "JWT_SECRET",
] as const;

/**
 * Comprobaciones estrictas (como en producción) para cualquier `NODE_ENV` que NO sea `development` ni `test`
 * («production», «prod», «staging»...: un nombre mal escrito no relaja la seguridad). Excepción deliberada: con
 * `NODE_ENV` sin definir (`npm run start:dev` no lo fija) las comprobaciones de ARRANQUE se mantienen permisivas
 * para no romper el desarrollo local y se avisa en el log. Eso NO vale para `x-ia-escenario`, que exige
 * `development`/`test` explícito (ver `ia/ia-config.ts`).
 */
export function arranqueEstricto(entorno: unknown): boolean {
  if (entorno === undefined || entorno === "") return false;
  return entorno !== "development" && entorno !== "test";
}

/** Se ejecuta al arrancar: si falta algo importante, el servidor se detiene con un mensaje claro. */
export function validateEnv(
  config: Record<string, unknown>,
): Record<string, unknown> {
  const faltantes = OBLIGATORIAS.filter(
    (clave) => config[clave] === undefined || config[clave] === "",
  );
  if (faltantes.length > 0) {
    throw new Error(
      `Faltan variables de entorno obligatorias: ${faltantes.join(", ")}. Revisa tu archivo .env (ver .env.example).`,
    );
  }

  const estricto = arranqueEstricto(config.NODE_ENV);
  if (config.NODE_ENV === undefined || config.NODE_ENV === "") {
    new Logger("Env").warn(
      "NODE_ENV no está definido: se trata como desarrollo para el arranque (sin exigir DOCUMENTOS_DIR ni ANONIMIZACION_CLAVE) y no se aceptan escenarios de prueba de IA. Define NODE_ENV=development para el desarrollo local.",
    );
  }

  if (estricto) {
    const dir = config.DOCUMENTOS_DIR;
    if (typeof dir !== "string" || dir === "" || !isAbsolute(dir)) {
      throw new Error(
        "Fuera de desarrollo/pruebas (p. ej. producción) DOCUMENTOS_DIR es obligatorio y debe ser una ruta absoluta (carpeta fuera del repositorio para los documentos de los casos).",
      );
    }
  }

  // En desarrollo/pruebas la clave es opcional: sin ella solo fallan (503) las rutas de anonimización.
  if (estricto && !leerClave(config.ANONIMIZACION_CLAVE)) {
    throw new Error(
      "Fuera de desarrollo/pruebas (p. ej. producción) ANONIMIZACION_CLAVE es obligatoria: base64 de 32 bytes (ver .env.example). Si se pierde, los mapas de seudónimos no se pueden descifrar.",
    );
  }

  validarIa(config);
  validarCorreo(config, estricto);
  validarLegal(config);

  const puerto = Number(config.DB_PORT);
  if (!Number.isInteger(puerto) || puerto <= 0) {
    throw new Error("DB_PORT debe ser un número entero positivo");
  }

  return { ...config, DB_PORT: puerto };
}

/** Con clave de Brevo hacen falta el remitente y la dirección de la web: los enlaces apuntan a ella. */
function validarCorreo(config: Record<string, unknown>, estricto: boolean): void {
  if (!config.BREVO_API_KEY) return;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(config.CORREO_REMITENTE ?? ""))) {
    throw new Error("BREVO_API_KEY requiere CORREO_REMITENTE con un correo válido (el remitente verificado en Brevo)");
  }
  if (!(estricto ? /^https:\/\/\S+$/ : /^https?:\/\/\S+$/).test(String(config.WEB_URL ?? ""))) {
    throw new Error("BREVO_API_KEY requiere WEB_URL con la dirección de la web (en producción, https://...)");
  }
}

/** Poner los textos legales en vigor exige tener completos los datos del titular: nadie acepta un «por completar». */
function validarLegal(config: Record<string, unknown>): void {
  const fecha = config.LEGAL_VIGENTE_DESDE;
  if (fecha === undefined || fecha === "") return;
  const d = new Date(`${String(fecha)}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== fecha) throw new Error("LEGAL_VIGENTE_DESDE debe ser una fecha AAAA-MM-DD");
  const faltan = Object.keys(DATOS_LEGALES).map((n) => `LEGAL_${n}`).filter((n) => !String(config[n] ?? "").trim());
  if (faltan.length > 0) throw new Error(`LEGAL_VIGENTE_DESDE requiere completar: ${faltan.join(", ")}`);
}

/** Variables de IA: valores desconocidos impiden arrancar (mejor fallar al inicio que gastar sin control). */
function validarIa(config: Record<string, unknown>): void {
  const proveedor = config.IA_PROVEEDOR;
  if (proveedor !== undefined && proveedor !== "" && proveedor !== "falso" && proveedor !== "gemini") {
    throw new Error("IA_PROVEEDOR solo admite los valores «falso» o «gemini»");
  }
  if (proveedor === "gemini") {
    const clave = config.GEMINI_API_KEY;
    if (typeof clave !== "string" || clave.trim() === "" || clave.trim() === "pon-aqui-tu-clave") {
      throw new Error("IA_PROVEEDOR=gemini requiere definir GEMINI_API_KEY en el .env");
    }
    // El nivel gratuito de Gemini puede usar los datos: o se confirma que son ficticios, o se declara una clave de pago.
    const ficticios = String(config.GEMINI_SOLO_DATOS_FICTICIOS) === "true";
    const pagoDeclarado = String(config.GEMINI_SOLO_DATOS_FICTICIOS) === "false" && String(config.GEMINI_PLAN_PAGO) === "true";
    if (!ficticios && !pagoDeclarado) {
      throw new Error(
        "El nivel gratuito de Gemini puede usar los datos: confirma GEMINI_SOLO_DATOS_FICTICIOS=true o usa una clave de pago y pon GEMINI_SOLO_DATOS_FICTICIOS=false junto con GEMINI_PLAN_PAGO=true",
      );
    }
    // La revisión automática de la anonimización solo es válida con el proveedor falso: con uno real la revisión
    // la hace un abogado, y Gemini nunca debe recibir texto no revisado por una persona.
    if (String(config.IA_REVISION_AUTOMATICA) === "true") {
      throw new Error("IA_PROVEEDOR=gemini no es compatible con IA_REVISION_AUTOMATICA=true: la revisión debe ser humana");
    }
    const presupuesto = config.GEMINI_PRESUPUESTO_RAZONAMIENTO;
    if (presupuesto !== undefined && presupuesto !== "" && (!Number.isInteger(Number(presupuesto)) || Number(presupuesto) < 0)) {
      throw new Error("GEMINI_PRESUPUESTO_RAZONAMIENTO debe ser un número entero mayor o igual que 0");
    }
    const tiempo = config.GEMINI_TIMEOUT_MS;
    if (tiempo !== undefined && tiempo !== "" && (!Number.isInteger(Number(tiempo)) || Number(tiempo) < 1)) {
      throw new Error("GEMINI_TIMEOUT_MS debe ser un número entero positivo");
    }
  }
  const enteros: [string, number][] = [
    ["IA_TIEMPO_MAX_MS", 1],
    ["IA_REINTENTOS", 0],
    ["IA_TOPE_DIARIO_TOKENS", 0],
    ["IA_TOPE_DIARIO_TOKENS_USUARIO", 0],
    ["IA_TAREAS_SIMULTANEAS", 1],
    ["IA_TAREAS_POR_USUARIO", 1],
  ];
  for (const [nombre, minimo] of enteros) {
    const valor = config[nombre];
    if (valor === undefined || valor === "") continue;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < minimo) {
      throw new Error(`${nombre} debe ser un número entero mayor o igual que ${minimo}`);
    }
  }
  for (const nombre of ["IA_COSTO_USD_MILLON_ENTRADA", "IA_COSTO_USD_MILLON_SALIDA"]) {
    const valor = config[nombre];
    if (valor === undefined || valor === "") continue;
    if (!Number.isFinite(Number(valor)) || Number(valor) < 0) throw new Error(`${nombre} debe ser un número mayor o igual que 0`);
  }
  const escenario = config.IA_FALSO_ESCENARIO;
  if (escenario !== undefined && escenario !== "" && !["ok", "fallo", "lento", "invalido", "inventa"].includes(String(escenario))) {
    throw new Error("IA_FALSO_ESCENARIO debe ser ok, fallo, lento, invalido o inventa");
  }
}
