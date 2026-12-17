import { FORMA_SEUDONIMO } from "../anonimizacion/motor/tipos";
import { CLAVES_PROHIBIDAS } from "./validador-esquema";

/** Forma de un seudónimo: `[PERSONA_1]`, `[FECHA_3 (2021)]` (solo categorías conocidas). */
const SEUDONIMO = new RegExp(`\\[${FORMA_SEUDONIMO}\\]`, "g");

/** Seudónimos con forma válida que aparecen en un texto. */
export function seudonimosEn(texto: string): string[] {
  return texto.match(SEUDONIMO) ?? [];
}

export interface Rehidratado {
  valor: unknown;
  /** El resultado trae seudónimos que no estaban en el texto enviado a la IA (los dejó como `[X_n]`). */
  inventados: boolean;
}

/**
 * Reemplaza por su valor real cada seudónimo ENVIADO a la IA en todos los textos de un resultado (no toca las
 * claves). Un seudónimo que no se envió se deja tal cual y se avisa en `inventados`. Solo se usa en el servidor,
 * al responder al abogado dueño del caso o al admin: lo guardado sigue anonimizado. Las claves `__proto__`,
 * `constructor` y `prototype` se omiten y los objetos se arman con `Object.defineProperty`.
 */
export function rehidratar(
  valor: unknown,
  inverso: ReadonlyMap<string, string>,
  enviados: ReadonlySet<string>,
): Rehidratado {
  const estado = { inventados: false };
  const recorrer = (v: unknown): unknown => {
    if (typeof v === "string") {
      return v.replace(SEUDONIMO, (s) => {
        if (!enviados.has(s)) {
          estado.inventados = true;
          return s;
        }
        return inverso.get(s) ?? s;
      });
    }
    if (Array.isArray(v)) return v.map(recorrer);
    if (v !== null && typeof v === "object") {
      const salida: Record<string, unknown> = {};
      for (const [k, x] of Object.entries(v)) {
        if (CLAVES_PROHIBIDAS.has(k)) continue;
        Object.defineProperty(salida, k, {
          value: recorrer(x),
          enumerable: true,
          writable: true,
          configurable: true,
        });
      }
      return salida;
    }
    return v;
  };
  const resultado = recorrer(valor);
  return { valor: resultado, inventados: estado.inventados };
}
