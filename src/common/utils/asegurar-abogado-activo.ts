import { BadRequestException, NotFoundException } from "@nestjs/common";
import { Repository } from "typeorm";
import { Abogado } from "../../entities/abogado.entity";

/** Para asignar un caso o una cita, el abogado debe existir y estar activo. */
export async function asegurarAbogadoActivo(
  repository: Repository<Abogado>,
  id: string,
): Promise<void> {
  const abogado = await repository.findOne({ where: { id } });
  if (!abogado) {
    throw new NotFoundException("Abogado no encontrado");
  }
  if (!abogado.activo) {
    throw new BadRequestException("El abogado seleccionado no está activo");
  }
}
