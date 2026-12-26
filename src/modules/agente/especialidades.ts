import { NombreAgente } from "../ia/agentes";

/**
 * Catálogo de especialidades del módulo Agente. Añadir una (por ejemplo Civil) = su prompt y su esquema en `prompts/`,
 * su agente en `ia/agentes.ts`, una entrada aquí y su corpus (`scripts/importar-norma.js`). En la primera versión solo
 * Familia tiene especialista: las demás se listan como no disponibles.
 */
export interface Especialidad {
  clave: string;
  nombre: string;
  /** Agente especialista; null mientras la especialidad no esté disponible. */
  agente: NombreAgente | null;
  /** Normas del corpus (por su nombre) en las que se apoya el especialista. */
  normas: string[];
  /** Palabras que identifican la especialidad (las usa el proveedor de prueba para enrutar). */
  palabras: string[];
}

export const ESPECIALIDADES: readonly Especialidad[] = [
  {
    clave: "familia",
    nombre: "Derecho de Familia",
    agente: "especialista_familia",
    normas: ["Ley 603", "Ley 1639"],
    palabras: [
      "divorcio",
      "matrimoni",
      "esposo",
      "esposa",
      "conyug",
      "hijo",
      "hija",
      "menor",
      "guarda",
      "tenencia",
      "custodia",
      "asistencia familiar",
      "pension",
      "alimento",
      "filiacion",
      "paternidad",
      "familia",
    ],
  },
  { clave: "civil", nombre: "Derecho Civil", agente: null, normas: [], palabras: [] },
  { clave: "penal", nombre: "Derecho Penal", agente: null, normas: [], palabras: [] },
];

export function especialidadPorClave(clave: string | null | undefined): Especialidad | null {
  return ESPECIALIDADES.find((e) => e.clave === clave) ?? null;
}

/** Especialidad con especialista disponible; null si no existe o aún no está disponible. */
export function especialidadDisponible(clave: string | null | undefined): Especialidad | null {
  const e = especialidadPorClave(clave);
  return e && e.agente ? e : null;
}

/** Respuesta fija cuando la consulta no es de ninguna especialidad disponible. */
export const RESPUESTA_FUERA_DE_ALCANCE = 
  "En esta versión solo atiendo Derecho de Familia boliviano y su proceso (Ley 603): divorcio, asistencia familiar, guarda, " +
  "régimen de visitas, filiación, bienes gananciales, medidas cautelares, audiencias, recursos y ejecución. " +
  "Tu consulta parece de otra materia, así que prefiero no responderla. Si tiene relación con un proceso familiar, " +
  "cuéntame cuál y la reviso desde ese punto de vista.";
