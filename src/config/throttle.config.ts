import { ExecutionContext } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ThrottlerModuleOptions } from "@nestjs/throttler";
import { arranqueEstricto } from "./env.validation";

export const MENSAJE_DEMASIADOS_INTENTOS = "Demasiados intentos. Espera un minuto.";
/** Direcciones del propio equipo, según el SOCKET de la conexión (nunca una cabecera ni `req.ip`). */
const DIRECCIONES_LOCALES = ["127.0.0.1", "::1", "::ffff:127.0.0.1"];

/** Solo con `NODE_ENV` igual a `development` o `test` de forma explícita (sin definir o cualquier otro valor: no). */
export function esEntornoDePruebas(entorno: unknown): boolean {
  return entorno !== undefined && entorno !== "" && !arranqueEstricto(entorno);
}

/**
 * Límite global de 120 peticiones por minuto y por IP (las rutas de acceso llevan uno más estricto).
 * `THROTTLE_EXCLUIR_LOCAL` exime a las conexiones que llegan desde el propio equipo (por el socket, no por cabeceras) para
 * que los scripts de verificación no se bloqueen. Solo se aplica con NODE_ENV=development o test explícito; sin definir la
 * variable también está activa en esos entornos, y `false` la desactiva. En cualquier otro entorno nunca exime a nadie.
 */
export function getThrottleConfig(config: ConfigService): ThrottlerModuleOptions {
  const variable = String(config.get("THROTTLE_EXCLUIR_LOCAL") ?? "").toLowerCase();
  const eximirLocal = esEntornoDePruebas(config.get("NODE_ENV")) && variable !== "false";
  return {
    throttlers: [{ name: "default", ttl: 60_000, limit: 120 }],
    errorMessage: MENSAJE_DEMASIADOS_INTENTOS,
    skipIf: (contexto: ExecutionContext) => {
      if (!eximirLocal) return false;
      const direccion = contexto.switchToHttp().getRequest<{ socket?: { remoteAddress?: string } }>().socket?.remoteAddress;
      return direccion !== undefined && DIRECCIONES_LOCALES.includes(direccion);
    },
  };
}
