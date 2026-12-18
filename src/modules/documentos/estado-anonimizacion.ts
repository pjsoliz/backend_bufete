import { EntityManager, In } from "typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { EstadoAnonimizacion } from "./dto/documento.dto";

export interface ResumenAnonimizacion {
  estado: EstadoAnonimizacion;
  /** Revisado automáticamente al subirlo (sin riesgos residuales). */
  automatica: boolean;
  /** Nombre del error si la anonimización automática al subir falló; null si no hubo error. */
  error: string | null;
}

/** Estado de anonimización de varios documentos (los que no tienen fila son `sin_anonimizar`). */
export async function cargarResumenAnonimizacion(
  manager: EntityManager,
  documentoIds: string[],
): Promise<Map<string, ResumenAnonimizacion>> {
  const resumenes = new Map<string, ResumenAnonimizacion>();
  if (documentoIds.length === 0) return resumenes;
  const filas = await manager.find(Anonimizacion, {
    select: { documentoId: true, estado: true, revisionAutomatica: true },
    where: { documentoId: In(documentoIds) },
  });
  for (const fila of filas) {
    resumenes.set(fila.documentoId, {
      estado: fila.estado,
      automatica: fila.estado === "revisado" && fila.revisionAutomatica,
      error: null,
    });
  }
  const errores: { id: string; error: string | null }[] = await manager.query(
    "SELECT id, error_anonimizacion AS error FROM caso_documentos WHERE id = ANY($1::uuid[]) AND error_anonimizacion IS NOT NULL",
    [documentoIds],
  );
  for (const e of errores) {
    // Si el documento ya tiene anonimización (la hizo el abogado después), el error viejo deja de importar.
    if (!resumenes.has(e.id)) resumenes.set(e.id, { estado: "sin_anonimizar", automatica: false, error: e.error });
  }
  return resumenes;
}

/** Solo el estado de anonimización (los que no tienen fila son `sin_anonimizar`). */
export async function cargarEstadosAnonimizacion(
  manager: EntityManager,
  documentoIds: string[],
): Promise<Map<string, EstadoAnonimizacion>> {
  const resumenes = await cargarResumenAnonimizacion(manager, documentoIds);
  return new Map([...resumenes].map(([id, r]) => [id, r.estado]));
}
