import { NotFoundException } from "@nestjs/common";
import { Not, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { ESTADO_ADMISION } from "../../common/utils/admision";
import { Caso } from "../../entities/caso.entity";

/**
 * Como `asegurarCasoDeRedaccion`, pero acepta también una admisión en curso del abogado (el análisis de un documento
 * recién subido, antes de crear el caso). 404 si no existe o es ajena. Devuelve si el caso es una admisión: en ese
 * caso no hay respuesta propuesta ni flujo de redacción (esos solo aplican a casos confirmados).
 */
export async function asegurarCasoDeAnalisis(
  casos: Repository<Caso>,
  casoId: string,
  alcance: Alcance,
): Promise<{ esAdmision: boolean }> {
  const caso = await casos.findOne({
    where: alcance ? { id: casoId, abogadoId: alcance } : { id: casoId },
    select: { id: true, estado: true },
  });
  if (!caso) throw new NotFoundException("Caso no encontrado");
  return { esAdmision: caso.estado === ESTADO_ADMISION };
}

/**
 * 404 si el caso no existe, no es del abogado o es una admisión en curso: la redacción solo aplica a casos
 * confirmados (una admisión «no existe» fuera de `/admisiones`).
 */
export async function asegurarCasoDeRedaccion(
  casos: Repository<Caso>,
  casoId: string,
  alcance: Alcance,
): Promise<void> {
  const existe = await casos.exists({
    where: alcance
      ? { id: casoId, abogadoId: alcance, estado: Not(ESTADO_ADMISION) }
      : { id: casoId, estado: Not(ESTADO_ADMISION) },
  });
  if (!existe) throw new NotFoundException("Caso no encontrado");
}
