import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/** Códigos de 6 dígitos cada 30 segundos (RFC 6238 con SHA-1): lo que usan Google Authenticator, Authy y similares. */
const PERIODO_S = 30;
const DIGITOS = 6;
/** Intervalos de margen a cada lado, por si el reloj del teléfono va algo desajustado. */
const MARGEN = 1;
const BASE32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";

export function aBase32(bytes: Buffer): string {
  let bits = "";
  for (const b of bytes) bits += b.toString(2).padStart(8, "0");
  return (bits.match(/.{1,5}/g) ?? []).map((g) => BASE32[parseInt(g.padEnd(5, "0"), 2)]).join("");
}

function deBase32(texto: string): Buffer {
  let bits = "";
  for (const c of texto) bits += BASE32.indexOf(c).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((g) => parseInt(g, 2)));
}

export const crearSecreto = (): string => aBase32(randomBytes(20));

export const pasoActual = (ahoraMs = Date.now()): number => Math.floor(ahoraMs / 1000 / PERIODO_S);

export function codigoDe(secreto: string, paso: number): string {
  const contador = Buffer.alloc(8);
  contador.writeBigUInt64BE(BigInt(paso));
  const mac = createHmac("sha1", deBase32(secreto)).update(contador).digest();
  const desde = mac[mac.length - 1] & 0x0f;
  return String((mac.readUInt32BE(desde) & 0x7fffffff) % 10 ** DIGITOS).padStart(DIGITOS, "0");
}

/** Intervalo al que corresponde el código, o null. Solo se aceptan posteriores a `ultimoPaso`: ninguno vale dos veces. */
export function verificarTotp(secreto: string, codigo: string, ultimoPaso: number, ahoraMs = Date.now()): number | null {
  if (!/^\d{6}$/.test(codigo)) return null;
  const ahora = pasoActual(ahoraMs);
  for (let paso = ahora - MARGEN; paso <= ahora + MARGEN; paso++) {
    if (paso > ultimoPaso && timingSafeEqual(Buffer.from(codigoDe(secreto, paso)), Buffer.from(codigo))) return paso;
  }
  return null;
}
