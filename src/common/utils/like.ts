/**
 * Patrón «contiene» para `ILIKE`: escapa `%`, `_` y `\` del texto del usuario para que se busquen literalmente
 * (PostgreSQL usa la barra invertida como escape por defecto).
 */
export function patronContiene(texto: string): string {
  return `%${texto.replace(/[\\%_]/g, "\\$&")}%`;
}
