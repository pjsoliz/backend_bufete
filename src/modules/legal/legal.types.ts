export const DOCUMENTOS_LEGALES = ["terminos", "privacidad"] as const;
export type NombreDocumento = (typeof DOCUMENTOS_LEGALES)[number];

/** Datos del titular que completan los textos: variable LEGAL_<nombre> del .env y cómo se llama si falta. */
export const DATOS_LEGALES = {
  TITULAR: "nombre o razón social",
  NIT: "NIT",
  DOMICILIO: "domicilio",
  CORREO: "correo de contacto",
  CIUDAD: "ciudad",
  ALOJAMIENTO: "proveedor de alojamiento",
} as const;

export interface BloqueLegal {
  tipo: "parrafo" | "lista";
  lineas: string[];
}

export interface TextoLegal {
  titulo: string;
  secciones: { titulo: string; bloques: BloqueLegal[] }[];
}

export interface DocumentoLegal extends TextoLegal {
  /** null = borrador. */
  vigenteDesde: string | null;
}

export interface EstadoAceptacion {
  pendiente: boolean;
  /** Identifica el texto publicado; se devuelve al aceptar. */
  huella: string | null;
  vigenteDesde: string | null;
}
