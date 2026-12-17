const cacheCaracteres = new Map<string, string>();

/** Normaliza un carácter UTF-16 a otro de longitud 1 (minúscula, sin tilde), para conservar las posiciones. */
function normalizarCaracter(c: string): string {
  const codigo = c.charCodeAt(0);
  if (codigo < 128) return c.toLowerCase();
  const guardado = cacheCaracteres.get(c);
  if (guardado !== undefined) return guardado;
  const n = c
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  const resultado = n.length === 1 ? n : c;
  cacheCaracteres.set(c, resultado);
  return resultado;
}

/** Misma longitud y mismas posiciones que el original: minúsculas y sin tildes. */
export function normalizarIndexado(texto: string): string {
  const partes: string[] = new Array<string>(texto.length);
  for (let i = 0; i < texto.length; i++) {
    partes[i] = normalizarCaracter(texto[i]);
  }
  return partes.join("");
}

/** Valor para comparar: minúsculas, sin tildes y espacios simples. */
export function normalizarValor(valor: string): string {
  return normalizarIndexado(valor).replace(/\s+/g, " ").trim();
}

export function escaparRegExp(valor: string): string {
  return valor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Dos rangos [inicio, fin) se solapan. */
export function solapan(
  a: { inicio: number; fin: number },
  b: { inicio: number; fin: number },
): boolean {
  return a.inicio < b.fin && b.inicio < a.fin;
}
