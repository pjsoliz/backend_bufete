/** Convierte un query param en entero; si no viene, devuelve undefined. */
export function parseOptionalInt(value?: string): number | undefined {
  return value ? parseInt(value, 10) : undefined;
}

/** Convierte un query param en entero; si no viene o no es válido, usa el valor por defecto. */
export function parseIntOr(
  value: string | undefined,
  fallback: number,
): number {
  return parseInt(value ?? "", 10) || fallback;
}
