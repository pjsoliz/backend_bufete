/**
 * Verificación de citas legales para el verificador de la Fase 7: una cita solo es válida si la norma y el
 * artículo están en el corpus cargado. Si no, `NO VERIFICADO`: prohibido inventar artículos, leyes o sentencias.
 */

export interface CitaParseada {
  /** Número de artículo normalizado: `210`, `210 bis`, `12 a`. */
  articulo: string;
  /** Norma tal como se escribió: `Ley 603`, `Código de las Familias`. */
  norma: string;
}

export type ResultadoCita =
  | {
      estado: "VERIFICADO";
      norma: string;
      numeroNorma: string | null;
      articulo: string;
      vigente: boolean;
      fuente: string | null;
    }
  | { estado: "NO VERIFICADO"; motivo: "formato_no_reconocido" | "norma_no_encontrada" | "articulo_no_encontrado" };

/** Norma del corpus tal como la necesita la comparación. */
export interface NormaCorpus {
  id: string;
  nombre: string;
  numero: string | null;
  vigente: boolean;
  fuente: string | null;
}

export interface ArticuloCorpus {
  vigente: boolean;
}

/** Acceso al corpus (lo implementa `NormasService`; las pruebas pueden pasar uno propio). */
export interface ConsultaCorpus {
  normas(): Promise<NormaCorpus[]>;
  articulo(normaId: string, numeroArticulo: string): Promise<ArticuloCorpus | null>;
}

/** Minúsculas, sin tildes, «n.°/nro./nº» fuera y espacios simples. */
export function normalizarNombreNorma(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\b(?:n[°ºo]\.?|nro\.?|numero)\s*(?=\d)/g, "")
    .replace(/[.,;:]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Normaliza el número de artículo: `210 BIS` -> `210 bis`, `210-bis` -> `210 bis`, `12-A` -> `12 a`. */
export function normalizarArticulo(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[°º.]/g, "")
    .replace(/[-\s]+/g, " ")
    .trim();
}

const CITA =
  /^\s*(?:art[íi]culo|art\.?)\s+(\d{1,4}(?:[ -]?(?:bis|ter|qu[aá]ter)|-(?-i:[A-Z]))?)\s*[°º]?\s*[,.]?\s*(?:de(?:l)?\s+(?:la\s+|el\s+)?|,?\s*)(.{2,200}?)\s*\.?\s*$/i;

/** Interpreta «Art. 210 de la Ley 603», «Artículo 210 del Código de las Familias», «art. 5 Ley N° 1739». */
export function parsearCita(texto: string): CitaParseada | null {
  if (typeof texto !== "string" || texto.length > 300) return null;
  const m = CITA.exec(texto);
  if (!m) return null;
  const norma = m[2].trim();
  if (norma.length < 2) return null;
  return { articulo: normalizarArticulo(m[1]), norma };
}

/** Una norma coincide si su nombre normalizado es igual al citado o uno empieza con el otro seguido de espacio. */
export function coincide(nombreNorma: string, citada: string): boolean {
  const a = normalizarNombreNorma(nombreNorma);
  const b = normalizarNombreNorma(citada);
  if (!a || !b) return false;
  return a === b || a.startsWith(`${b} `) || b.startsWith(`${a} `);
}

export async function verificarCita(texto: string, corpus: ConsultaCorpus): Promise<ResultadoCita> {
  const cita = parsearCita(texto);
  if (!cita) return { estado: "NO VERIFICADO", motivo: "formato_no_reconocido" };
  const candidatas = (await corpus.normas()).filter((n) => coincide(n.nombre, cita.norma));
  if (candidatas.length === 0) return { estado: "NO VERIFICADO", motivo: "norma_no_encontrada" };
  for (const norma of candidatas) {
    const articulo = await corpus.articulo(norma.id, cita.articulo);
    if (articulo) {
      return {
        estado: "VERIFICADO",
        norma: norma.nombre,
        numeroNorma: norma.numero,
        articulo: cita.articulo,
        vigente: norma.vigente && articulo.vigente,
        fuente: norma.fuente,
      };
    }
  }
  return { estado: "NO VERIFICADO", motivo: "articulo_no_encontrado" };
}
