import { isAbsolute } from "node:path";

const OBLIGATORIAS = [
  "DB_HOST",
  "DB_PORT",
  "DB_USERNAME",
  "DB_PASSWORD",
  "DB_DATABASE",
  "JWT_SECRET",
] as const;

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

  if (config.NODE_ENV === "production") {
    const dir = config.DOCUMENTOS_DIR;
    if (typeof dir !== "string" || dir === "" || !isAbsolute(dir)) {
      throw new Error(
        "En producción DOCUMENTOS_DIR es obligatorio y debe ser una ruta absoluta (carpeta fuera del repositorio para los documentos de los casos).",
      );
    }
  }

  const puerto = Number(config.DB_PORT);
  if (!Number.isInteger(puerto) || puerto <= 0) {
    throw new Error("DB_PORT debe ser un número entero positivo");
  }

  return { ...config, DB_PORT: puerto };
}
