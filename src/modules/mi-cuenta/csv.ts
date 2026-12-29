export type Fila = Record<string, unknown>;

function celda(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  let texto = typeof valor === "object" ? JSON.stringify(valor) : String(valor);
  // Una celda que empieza así la ejecutaría Excel como fórmula: el apóstrofo la deja como texto.
  if (/^[=+\-@\t\r]/.test(texto)) texto = `'${texto}`;
  return /[";\r\n]/.test(texto) ? `"${texto.replace(/"/g, '""')}"` : texto;
}

/** CSV que Excel en español abre sin asistente: punto y coma, y marca BOM para las tildes. */
export function aCsv(filas: Fila[], columnas: string[]): string {
  const lineas = [columnas.join(";"), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(";"))];
  return `\uFEFF${lineas.join("\r\n")}\r\n`;
}
