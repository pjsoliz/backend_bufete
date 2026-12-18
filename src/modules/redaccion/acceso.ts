import { NotFoundException } from "@nestjs/common";
import { Not, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { ESTADO_ADMISION } from "../../common/utils/admision";
import { Caso } from "../../entities/caso.entity";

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
