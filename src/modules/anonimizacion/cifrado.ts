import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const VERSION = 1;
const LARGO_IV = 12;
const LARGO_TAG = 16;

/** Clave AES-256 desde base64 (32 bytes); `null` si falta o no es válida. */
export function leerClave(base64: unknown): Buffer | null {
  if (typeof base64 !== "string") return null;
  const limpio = base64.trim();
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(limpio)) return null;
  const clave = Buffer.from(limpio, "base64");
  return clave.length === 32 ? clave : null;
}

/** AES-256-GCM. `aad` (el id del caso) ata el cifrado a su contexto. Formato: versión | iv | tag | datos. */
export function cifrar(texto: string, clave: Buffer, aad: string): string {
  const iv = randomBytes(LARGO_IV);
  const cifrador = createCipheriv("aes-256-gcm", clave, iv);
  cifrador.setAAD(Buffer.from(aad));
  const datos = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  return Buffer.concat([
    Buffer.from([VERSION]),
    iv,
    cifrador.getAuthTag(),
    datos,
  ]).toString("base64");
}

export function descifrar(cifrado: string, clave: Buffer, aad: string): string {
  const bruto = Buffer.from(cifrado, "base64");
  if (bruto.length < 1 + LARGO_IV + LARGO_TAG || bruto[0] !== VERSION) {
    throw new Error("Formato de mapa cifrado desconocido");
  }
  const iv = bruto.subarray(1, 1 + LARGO_IV);
  const tag = bruto.subarray(1 + LARGO_IV, 1 + LARGO_IV + LARGO_TAG);
  const datos = bruto.subarray(1 + LARGO_IV + LARGO_TAG);
  const descifrador = createDecipheriv("aes-256-gcm", clave, iv);
  descifrador.setAAD(Buffer.from(aad));
  descifrador.setAuthTag(tag);
  return Buffer.concat([descifrador.update(datos), descifrador.final()]).toString("utf8");
}
