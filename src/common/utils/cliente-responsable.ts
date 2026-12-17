import { BadRequestException } from "@nestjs/common";
import { IsNull, Repository } from "typeorm";
import { Cliente } from "../../entities/cliente.entity";

/** Un caso o una cita siempre son del abogado responsable del cliente. */
export function asegurarMismoResponsable(
  cliente: Cliente,
  abogadoId: string,
): void {
  if (cliente.abogadoId && cliente.abogadoId !== abogadoId) {
    throw new BadRequestException(
      "El cliente está a cargo de otro abogado. Reasigne primero el cliente.",
    );
  }
}

/** Un cliente sin responsable queda a cargo del abogado de su caso o cita. */
export async function asignarSiSinResponsable(
  repository: Repository<Cliente>,
  clienteId: string,
  abogadoId: string,
): Promise<void> {
  await repository.update(
    { id: clienteId, abogadoId: IsNull() },
    { abogadoId },
  );
}
