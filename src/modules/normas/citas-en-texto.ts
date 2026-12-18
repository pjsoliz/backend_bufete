/**
 * Citas legales dentro de un texto libre: «Art. 210 de la Ley 603», «Artículo 12-A del Código de las Familias».
 * Expresiones acotadas (cada repetición exige un separador; «Código» solo admite una lista cerrada de códigos): sin ReDoS.
 */

export interface CitaEnTexto {
  /** Número de artículo tal como se escribió. */
  articulo: string;
  /** Norma tal como se escribió: `Ley 603`, `Código de las Familias`. */
  norma: string;
}

const ARTICULO = String.raw`\d{1,4}(?:[ -]?(?:bis|ter|qu[aá]ter)|-[A-Z])?`;
const NORMA = String.raw`(?:Ley[ \t]{1,4}(?:N[°º.]{0,2}[ \t]{0,3})?\d{1,5}(?:/\d{2,4})?|C[óo]digo[ \t]{1,4}(?:(?:de[ \t]{1,4}las[ \t]{1,4})?Familias|(?:de[ \t]{1,4}la[ \t]{1,4})?Ni[ñn]a,?[ \t]{1,4}Ni[ñn]o[ \t]{1,4}y[ \t]{1,4}Adolescente|Procesal[ \t]{1,4}Civil|Procesal[ \t]{1,4}Penal|Civil|Penal|(?:del[ \t]{1,4})?Trabajo))`;
const PATRON = String.raw`\b(?:art[íi]culos?|arts?\.)[ \t]{1,4}(${ARTICULO})[ \t]{0,3}[°º]?[ \t]{0,3},?[ \t]{1,4}de(?:l)?[ \t]{1,4}(?:la[ \t]{1,4}|el[ \t]{1,4})?(${NORMA})`;

/** Máximo de caracteres que se examinan de un texto (cota de tiempo). */
const MAX_EXAMINADO = 300_000;

function nuevoPatron(): RegExp {
  return new RegExp(PATRON, "giu");
}

/** Citas halladas en el texto (sin repetir, en orden de aparición). */
export function extraerCitasDeTexto(texto: string): CitaEnTexto[] {
  const vistas = new Set<string>();
  const citas: CitaEnTexto[] = [];
  for (const m of texto.slice(0, MAX_EXAMINADO).matchAll(nuevoPatron())) {
    const articulo = m[1].trim();
    const norma = m[2].replace(/\s+/g, " ").trim();
    const llave = `${articulo.toLowerCase()}|${norma.toLowerCase()}`;
    if (vistas.has(llave)) continue;
    vistas.add(llave);
    citas.push({ articulo, norma });
  }
  return citas;
}

/**
 * Sustituye por «cita» las citas del texto que `esDelCorpus` acepta (para el escáner de riesgo residual: el nombre de
 * una norma que está en el corpus no es un nombre de persona). Las demás se dejan y se escanean como texto normal.
 */
export function sinCitasEnTexto(texto: string, esDelCorpus: (cita: CitaEnTexto) => boolean): string {
  if (texto.length > MAX_EXAMINADO) return texto;
  return texto.replace(nuevoPatron(), (completa: string, articulo: string, norma: string) =>
    esDelCorpus({ articulo: articulo.trim(), norma: norma.replace(/\s+/g, " ").trim() }) ? "cita" : completa,
  );
}
