import { BadRequestException } from "@nestjs/common";

/** Cabecera con el total de filas (sin paginar) de un listado. Expuesta en CORS (`main.ts`). */
export const CABECERA_TOTAL = "X-Total-Count";
export const MAX_POR_PAGINA = 100;
const POR_PAGINA_DEFECTO = 20;

export interface Pagina {
  limite: number;
  salto: number;
}

/** Filas de un listado y el total sin paginar. */
export interface Listado<T> {
  filas: T[];
  total: number;
}

/** `pagina` (desde 1) y `porPagina`; sin `pagina` devuelve null: el listado sale completo, como siempre. */
export function leerPagina(pagina?: string | number, porPagina?: string | number): Pagina | null {
  if (pagina === undefined || pagina === "") return null;
  const p = Number(pagina);
  const n = porPagina === undefined || porPagina === "" ? POR_PAGINA_DEFECTO : Number(porPagina);
  if (!Number.isInteger(p) || p < 1 || p > 1_000_000 || !Number.isInteger(n) || n < 1 || n > MAX_POR_PAGINA) {
    throw new BadRequestException(`pagina debe ser un entero desde 1 y porPagina un entero de 1 a ${MAX_POR_PAGINA}`);
  }
  return { limite: n, salto: (p - 1) * n };
}
