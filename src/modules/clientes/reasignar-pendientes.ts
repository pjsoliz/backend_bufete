import { BadRequestException, ConflictException } from "@nestjs/common";
import { EntityManager, In, Not } from "typeorm";
import { ESTADO_ADMISION } from "../../common/utils/admision";
import { Caso } from "../../entities/caso.entity";
import { Cita } from "../../entities/cita.entity";
import {
  CASOS_CERRADOS,
  CITAS_POR_ATENDER,
} from "../../common/utils/cliente-responsable";
import { getFechaHoraBolivia } from "../citas/citas.constants";

/** Cerrados y admisiones (borradores sin cliente): no cuentan como casos abiertos del cliente. */
const NO_ABIERTOS = [...CASOS_CERRADOS, ESTADO_ADMISION];

const horario = (cita: Cita): string =>
  `${cita.fecha} ${cita.hora.substring(0, 5)}`;

/**
 * Al reasignar un cliente, sus casos abiertos y citas por atender pasan al nuevo abogado;
 * el historial cerrado se queda con quien lo llevó. Debe ejecutarse dentro de una transacción.
 */
export async function reasignarPendientes(
  manager: EntityManager,
  clienteId: string,
  abogadoId: string,
): Promise<void> {
  const porMover = await manager.find(Cita, {
    where: {
      clienteId,
      abogadoId: Not(abogadoId),
      estado: In(CITAS_POR_ATENDER),
    },
  });

  if (porMover.length > 0) {
    const agenda = await manager.find(Cita, {
      where: { abogadoId, estado: In(CITAS_POR_ATENDER) },
    });
    const ocupados = new Set(agenda.map(horario));
    // Las citas ya pasadas también se mueven, pero no pueden chocar con nada
    const { hoyStr } = getFechaHoraBolivia();
    for (const cita of porMover.filter((c) => String(c.fecha) >= hoyStr)) {
      if (ocupados.has(horario(cita))) {
        throw new ConflictException(
          `El nuevo abogado ya tiene una cita el ${horario(cita)}. Reprograme una de las dos antes de reasignar.`,
        );
      }
      ocupados.add(horario(cita));
    }
    await manager.update(
      Cita,
      { id: In(porMover.map((cita) => cita.id)) },
      { abogadoId },
    );
  }

  await manager.update(
    Caso,
    {
      clienteId,
      abogadoId: Not(abogadoId),
      estado: Not(In(NO_ABIERTOS)),
    },
    { abogadoId },
  );
}

/** Un cliente con casos abiertos o citas por atender no puede quedarse sin responsable. */
export async function asegurarSinPendientes(
  manager: EntityManager,
  clienteId: string,
): Promise<void> {
  const casos = await manager.count(Caso, {
    where: { clienteId, estado: Not(In(NO_ABIERTOS)) },
  });
  const citas = await manager.count(Cita, {
    where: { clienteId, estado: In(CITAS_POR_ATENDER) },
  });
  if (casos + citas > 0) {
    throw new BadRequestException(
      "El cliente tiene casos abiertos o citas pendientes: asigne otro abogado en lugar de dejarlo sin responsable.",
    );
  }
}
