/**
 * Lista de requisitos para elaborar un escrito (sin IA, determinista): qué le falta al caso antes de redactar. Lo que
 * «bloquea» impide abrir el formulario de redacción; lo que «avisa» solo se muestra.
 */

export const TIPOS_ESCRITO_REQUISITOS = ["demanda", "contestacion", "memorial", "recurso", "otro"] as const;
export type TipoEscritoRequisitos = (typeof TIPOS_ESCRITO_REQUISITOS)[number];

export type GravedadRequisito = "bloquea" | "aviso";

export interface RequisitoFaltante {
  campo: string;
  mensaje: string;
  gravedad: GravedadRequisito;
}

export interface DocumentoRequisitos {
  id: string;
  nombre: string;
  tipoDocumento: string;
  /** Anonimización revisada (manual o automática). */
  revisado: boolean;
}

export interface DatosRequisitos {
  juzgado: string | null;
  nurej: string | null;
  clienteId: string | null;
  tipoCasoId: string | null;
  descripcion: string | null;
  documentos: DocumentoRequisitos[];
}

export interface ResultadoRequisitos {
  tipoEscrito: TipoEscritoRequisitos;
  listo: boolean;
  faltantes: RequisitoFaltante[];
  documentosRevisados: { id: string; nombre: string }[];
}

const vacio = (v: string | null): boolean => v === null || v.trim() === "";

export function evaluarRequisitos(tipoEscrito: TipoEscritoRequisitos, d: DatosRequisitos): ResultadoRequisitos {
  const faltantes: RequisitoFaltante[] = [];
  const revisados = d.documentos.filter((x) => x.revisado);
  const sinRevisar = d.documentos.length - revisados.length;

  if (vacio(d.juzgado)) {
    faltantes.push({ campo: "juzgado", mensaje: "Falta el juzgado del caso: indícalo en los datos del caso", gravedad: "bloquea" });
  }
  // La demanda inicia el proceso: aún no tiene número de causa.
  if (tipoEscrito !== "demanda" && vacio(d.nurej)) {
    faltantes.push({ campo: "nurej", mensaje: "Falta el NUREJ (número de causa) del caso", gravedad: "bloquea" });
  }
  if (!d.clienteId) {
    faltantes.push({ campo: "cliente", mensaje: "El caso no tiene cliente", gravedad: "bloquea" });
  }
  if (revisados.length === 0) {
    faltantes.push({
      campo: "documentos",
      mensaje: "Sube y revisa al menos un documento del caso para que el escrito se base en hechos",
      gravedad: "bloquea",
    });
  }
  if (!d.tipoCasoId) {
    faltantes.push({ campo: "tipoCaso", mensaje: "El caso no tiene tipo de proceso", gravedad: "aviso" });
  }
  if (vacio(d.descripcion)) {
    faltantes.push({ campo: "descripcion", mensaje: "El caso no tiene descripción de los hechos", gravedad: "aviso" });
  }
  if (!d.documentos.some((x) => x.tipoDocumento === "prueba")) {
    faltantes.push({ campo: "prueba", mensaje: "No hay prueba documental cargada en el caso", gravedad: "aviso" });
  }
  if (sinRevisar > 0) {
    faltantes.push({
      campo: "documentosSinRevisar",
      mensaje: `${sinRevisar} documento(s) del caso no están revisados y no se usarán`,
      gravedad: "aviso",
    });
  }
  return {
    tipoEscrito,
    listo: !faltantes.some((f) => f.gravedad === "bloquea"),
    faltantes,
    documentosRevisados: revisados.map((x) => ({ id: x.id, nombre: x.nombre })),
  };
}
