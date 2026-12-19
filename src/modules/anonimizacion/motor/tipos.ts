/**
 * Categorías de datos personales que detecta el motor. El seudónimo es `[CATEGORIA_n]`; solo el de FECHA lleva
 * además el año: `[FECHA_3 (2021)]`.
 */
export const CATEGORIAS = [
  "PERSONA",
  "MENOR",
  "CI",
  "NIT",
  "TELEFONO",
  "CORREO",
  "DIRECCION",
  "FECHA_NAC",
  "PLACA",
  "CAUSA",
  "MATRICULA",
  "CUENTA",
  "JUZGADO",
  "LUGAR",
  "INSTITUCION",
  "FECHA",
  "MONTO",
] as const;

export type Categoria = (typeof CATEGORIAS)[number];

/** Fuente de la expresión de un seudónimo sin corchetes: `PERSONA_1`, `FECHA_3 (2021)`. Solo categorías conocidas. */
export const FORMA_SEUDONIMO = `(?:${CATEGORIAS.join("|")})_\\d{1,9}(?: \\(\\d{4}\\))?`;

/** Seudónimo con corchetes (`[PERSONA_1]`). Crear una copia con `new RegExp(PATRON_SEUDONIMO.source, "g")` si hace falta. */
export const PATRON_SEUDONIMO = new RegExp(`\\[${FORMA_SEUDONIMO}\\]`, "g");

/** Dato detectado: posiciones UTF-16 sobre el texto original (`fin` exclusivo). Nunca lleva el valor real. */
export interface Entidad {
  inicio: number;
  fin: number;
  categoria: Categoria;
  seudonimo: string;
}

/**
 * Mapa de seudónimos de un caso (se guarda cifrado; nunca sale del servidor).
 * `entradas`: clave `CATEGORIA|valor normalizado` -> seudónimo.
 * `noEsDato`: claves `CATEGORIA|valor normalizado` que el abogado marcó como «no es dato personal».
 */
export interface MapaSeudonimos {
  version: 1;
  contadores: Record<string, number>;
  entradas: Record<string, string>;
  noEsDato: string[];
}

export interface AjusteAgregar {
  inicio: number;
  fin: number;
  categoria: Categoria;
}

export interface AjusteQuitar {
  inicio: number;
  fin: number;
}

export interface Ajustes {
  agregar: AjusteAgregar[];
  quitar: AjusteQuitar[];
}

export interface EntradaMotor {
  texto: string;
  /**
   * Documento que se procesa. Con él, la edad de un menor recibe un seudónimo estable entre recálculos
   * (clave reservada `MENOR|edad@<documentoId>:<inicio>`); sin él, cada pasada numera la edad de nuevo.
   */
  documentoId?: string;
  /** Nombres completos que el sistema ya conoce del caso (cliente, abogado). */
  nombresConocidos: string[];
  /** CI (cédulas) de los clientes del caso: datos personales conocidos que se ocultan aunque no lleven «C.I.» delante. */
  cisConocidos?: string[];
  mapa: MapaSeudonimos;
  ajustes?: Ajustes;
}

export interface SalidaMotor {
  entidades: Entidad[];
  textoAnonimo: string;
  mapa: MapaSeudonimos;
  cobertura: Record<string, number>;
}

/** Hallazgo antes de resolver solapamientos. */
export interface Candidato {
  inicio: number;
  fin: number;
  categoria: Categoria;
  /** Clave del mapa; si falta se calcula como `CATEGORIA|valor normalizado`. */
  clave?: string;
  /** Menor número = más prioridad en un empate de longitud. */
  prioridad: number;
  /** Agregado manualmente por el abogado: gana siempre. */
  forzada?: boolean;
  /** No se registra en el mapa del caso: lleva su propio número de seudónimo (solo la edad de un menor sin `documentoId`). */
  sinMapa?: boolean;
}

/** Contexto compartido por los detectores. */
export interface Contexto {
  texto: string;
  /** Texto normalizado con las mismas posiciones que `texto` (minúsculas, sin tildes). */
  tn: string;
  /** 1 donde hay un topónimo (Santa Cruz, La Paz...) que no debe leerse como nombre. */
  bloqueado: Uint8Array;
  nombresConocidos: string[];
  cisConocidos: string[];
  documentoId?: string;
}

/** Marca de las claves reservadas del mapa para la edad de un menor: `MENOR|edad@<documentoId>:<inicio>`. */
export const MARCA_EDAD = "|edad@";

/** Las claves de edad se ligan a un documento y una posición: no son un valor que buscar en otros textos. */
export function esClaveDeEdad(clave: string): boolean {
  return PATRON_CLAVE_EDAD.test(clave);
}

/** Forma exacta de una clave de edad: `MENOR|edad@<uuid>:<posición>`. */
const PATRON_CLAVE_EDAD = /^MENOR\|edad@[0-9a-f-]{36}:\d+$/;

/** Prefijo de las claves de edad de un documento (para podarlas al borrarlo). */
export function prefijoClavesEdad(documentoId: string): string {
  return `MENOR${MARCA_EDAD}${documentoId}:`;
}

export function mapaVacio(): MapaSeudonimos {
  return { version: 1, contadores: {}, entradas: {}, noEsDato: [] };
}

/** Qué encontró el escáner de riesgo residual. */
export type CategoriaResidual =
  | "DIGITOS"
  | "CORREO"
  | "TELEFONO"
  | "NOMBRE_PROBABLE"
  | "NOMBRE_DICCIONARIO"
  | "SEUDONIMO_DESCONOCIDO";

/** Posición (UTF-16, `fin` exclusivo) sobre el texto anónimo. Nunca lleva el valor. */
export interface HallazgoResidual {
  categoria: CategoriaResidual;
  inicio: number;
  fin: number;
}
