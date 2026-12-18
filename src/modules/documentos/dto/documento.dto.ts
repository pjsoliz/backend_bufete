import { IsIn, IsOptional } from "class-validator";
import { CasoDocumento } from "../../../entities/caso-documento.entity";

export const TIPOS_DOCUMENTO = [
  "demanda",
  "contestacion",
  "memorial",
  "resolucion",
  "sentencia",
  "prueba",
  "acta",
  "otro",
] as const;

export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];

/** Campos de texto del formulario multipart (el archivo viaja en `archivo`). */
export class UploadDocumentoDto {
  @IsOptional()
  @IsIn(TIPOS_DOCUMENTO)
  tipoDocumento?: TipoDocumento;
}

export type EstadoAnonimizacion = "sin_anonimizar" | "borrador" | "revisado";

export type EstadoTexto = "pendiente" | "extraido" | "sin_texto" | "error";

/** Lo único que la API expone de un documento fuera de `/texto`. */
export interface DocumentoResumen {
  id: string;
  casoId: string;
  nombreArchivo: string;
  tipoDocumento: string;
  mimeType: string | null;
  tamanoBytes: number | null;
  estadoTexto: string;
  caracteres: number | null;
  createdAt: Date;
  creadoPorUsuarioId: string | null;
  estadoAnonimizacion: EstadoAnonimizacion;
  /** Anonimización del documento: `automatica` = se revisó sola al subirlo (sin riesgos residuales). */
  anonimizacion: { automatica: boolean; error: string | null };
}

export interface DocumentoTexto {
  id: string;
  estadoTexto: string;
  caracteres: number | null;
  texto: string | null;
}

export const COLUMNAS_RESUMEN = [
  "id",
  "casoId",
  "nombreArchivo",
  "tipoDocumento",
  "mimeType",
  "tamanoBytes",
  "estadoTexto",
  "caracteres",
  "createdAt",
  "creadoPorUsuarioId",
] as const satisfies readonly (keyof CasoDocumento)[];

export function aResumen(
  doc: CasoDocumento,
  estadoAnonimizacion: EstadoAnonimizacion = doc.estadoAnonimizacion ??
    "sin_anonimizar",
  automatica: boolean = doc.anonimizacion?.automatica ?? false,
  error: string | null = doc.anonimizacion?.error ?? null,
): DocumentoResumen {
  return {
    id: doc.id,
    casoId: doc.casoId,
    nombreArchivo: doc.nombreArchivo,
    tipoDocumento: doc.tipoDocumento,
    mimeType: doc.mimeType,
    tamanoBytes: doc.tamanoBytes,
    estadoTexto: doc.estadoTexto,
    caracteres: doc.caracteres,
    createdAt: doc.createdAt,
    creadoPorUsuarioId: doc.creadoPorUsuarioId,
    estadoAnonimizacion,
    anonimizacion: { automatica: estadoAnonimizacion === "revisado" && automatica, error },
  };
}
