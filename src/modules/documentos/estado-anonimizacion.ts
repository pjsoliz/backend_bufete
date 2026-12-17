import { EntityManager, In } from "typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { EstadoAnonimizacion } from "./dto/documento.dto";

/** Estado de anonimización de varios documentos (los que no tienen fila son `sin_anonimizar`). */
export async function cargarEstadosAnonimizacion(
  manager: EntityManager,
  documentoIds: string[],
): Promise<Map<string, EstadoAnonimizacion>> {
  const estados = new Map<string, EstadoAnonimizacion>();
  if (documentoIds.length === 0) return estados;
  const filas = await manager.find(Anonimizacion, {
    select: { documentoId: true, estado: true },
    where: { documentoId: In(documentoIds) },
  });
  for (const fila of filas) estados.set(fila.documentoId, fila.estado);
  return estados;
}
