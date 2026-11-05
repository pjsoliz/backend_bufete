/** Convierte el query param 'true' | 'false' en boolean; cualquier otro valor significa "sin filtro". */
export function parseOptionalBoolean(value?: string): boolean | undefined {
  if (value === 'true') return true;
  if (value === 'false') return false;
  return undefined;
}
