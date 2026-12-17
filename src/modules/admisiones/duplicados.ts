/**
 * Coincidencias entre los datos propuestos para un cliente y los clientes que ya existen (solo los del alcance del
 * usuario: quien llama pasa únicamente esos). Funciones puras, sin acceso a la base.
 */

export type MotivoDuplicado = "telefono" | "correo" | "nombre";

export interface ClienteCandidato {
  id: string;
  nombreCompleto: string;
  telefono: string | null;
  email: string | null;
}

export interface Duplicado extends ClienteCandidato {
  motivo: MotivoDuplicado;
}

/** Máximo de duplicados que se devuelven. */
export const MAX_DUPLICADOS = 5;
/** Dígitos mínimos para comparar un teléfono, y cuántos (los últimos) se comparan. */
const DIGITOS_MIN_TELEFONO = 7;
const DIGITOS_COMPARADOS = 8;
/** Palabras mínimas del nombre más corto para dar un nombre por coincidente («María» sola no cuenta). */
const PALABRAS_MIN_NOMBRE = 2;

/** Solo dígitos, últimos 8; `null` si hay muy pocos para comparar. */
export function normalizarTelefono(valor: string | null | undefined): string | null {
  const digitos = (valor ?? "").replace(/\D/g, "");
  if (digitos.length < DIGITOS_MIN_TELEFONO) return null;
  return digitos.slice(-DIGITOS_COMPARADOS);
}

export function normalizarCorreo(valor: string | null | undefined): string | null {
  const correo = (valor ?? "").trim().toLowerCase();
  return correo.length > 0 ? correo : null;
}

/** Palabras en minúsculas y sin tildes ni signos. */
export function palabrasDeNombre(valor: string | null | undefined): string[] {
  return (valor ?? "")
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .split(/[^a-z0-9ñ]+/u)
    .filter((p) => p.length > 0);
}

/** El nombre más corto (con 2 palabras o más) está incluido, palabra por palabra, en el más largo. */
export function nombresParecidos(a: string, b: string): boolean {
  const pa = new Set(palabrasDeNombre(a));
  const pb = new Set(palabrasDeNombre(b));
  const [corto, largo] = pa.size <= pb.size ? [pa, pb] : [pb, pa];
  if (corto.size < PALABRAS_MIN_NOMBRE) return false;
  return [...corto].every((p) => largo.has(p));
}

const PRIORIDAD: Record<MotivoDuplicado, number> = { telefono: 0, correo: 1, nombre: 2 };

export function buscarDuplicados(
  propuesto: { nombreCompleto: string; telefono: string | null; email: string | null },
  clientes: readonly ClienteCandidato[],
): Duplicado[] {
  const telefono = normalizarTelefono(propuesto.telefono);
  const correo = normalizarCorreo(propuesto.email);
  const encontrados: Duplicado[] = [];
  for (const c of clientes) {
    let motivo: MotivoDuplicado | null = null;
    if (telefono && normalizarTelefono(c.telefono) === telefono) motivo = "telefono";
    else if (correo && normalizarCorreo(c.email) === correo) motivo = "correo";
    else if (nombresParecidos(propuesto.nombreCompleto, c.nombreCompleto)) motivo = "nombre";
    if (motivo) {
      encontrados.push({
        id: c.id,
        nombreCompleto: c.nombreCompleto,
        telefono: c.telefono,
        email: c.email,
        motivo,
      });
    }
  }
  encontrados.sort(
    (x, y) =>
      PRIORIDAD[x.motivo] - PRIORIDAD[y.motivo] || x.nombreCompleto.localeCompare(y.nombreCompleto, "es"),
  );
  return encontrados.slice(0, MAX_DUPLICADOS);
}
