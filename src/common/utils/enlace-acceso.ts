import { createHash, randomBytes } from "node:crypto";

const HORAS_ENLACE = 48;

/** No es un hash de bcrypt: ninguna contraseña coincide, la cuenta no puede entrar hasta usar su enlace. */
export const CONTRASENA_SIN_DEFINIR = "!sin-definir";

export const crearTokenEnlace = (): string => randomBytes(32).toString("base64url");

/** En la base solo se guarda la huella: quien la lea no puede reconstruir el enlace. */
export const huellaEnlace = (token: string): string => createHash("sha256").update(token).digest("hex");

export const caducidadEnlace = (): Date => new Date(Date.now() + HORAS_ENLACE * 3_600_000);
