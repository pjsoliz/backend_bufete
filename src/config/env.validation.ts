import { isAbsolute } from "node:path";
import { Logger } from "@nestjs/common";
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

  const puerto = Number(config.DB_PORT);
  if (!Number.isInteger(puerto) || puerto <= 0) {
    throw new Error("DB_PORT debe ser un número entero positivo");
  }

  return { ...config, DB_PORT: puerto };
}

/** Variables de IA: valores desconocidos impiden arrancar (mejor fallar al inicio que gastar sin control). */
function validarIa(config: Record<string, unknown>): void {
  const proveedor = config.IA_PROVEEDOR;
  if (proveedor !== undefined && proveedor !== "" && proveedor !== "falso") {
    throw new Error("IA_PROVEEDOR solo admite el valor «falso» por ahora");
  }
  const enteros: [string, number][] = [
    ["IA_TIEMPO_MAX_MS", 1],
    ["IA_REINTENTOS", 0],
    ["IA_TOPE_DIARIO_TOKENS", 0],
    ["IA_TOPE_DIARIO_TOKENS_USUARIO", 0],
  ];
  for (const [nombre, minimo] of enteros) {
    const valor = config[nombre];
    if (valor === undefined || valor === "") continue;
    const n = Number(valor);
    if (!Number.isInteger(n) || n < minimo) {
      throw new Error(`${nombre} debe ser un número entero mayor o igual que ${minimo}`);
    }
  }
  const escenario = config.IA_FALSO_ESCENARIO;
  if (escenario !== undefined && escenario !== "" && !["ok", "fallo", "lento", "invalido", "inventa"].includes(String(escenario))) {
    throw new Error("IA_FALSO_ESCENARIO debe ser ok, fallo, lento, invalido o inventa");
  }
}
