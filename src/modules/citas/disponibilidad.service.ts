import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, In, Repository } from "typeorm";
import { Cita } from "../../entities/cita.entity";
import { citasSeSuperponen, DURACION_CITA_MIN, minutosDeHora } from "./citas.constants";

@Injectable()
export class DisponibilidadService {
  constructor(
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
  ) {}

  /**
   * Valida disponibilidad básica para crear o editar una cita:
   * - No fines de semana (sábado o domingo).
   * - Sin colisión de horario para el mismo abogado.
   */
  async validateCitaDisponibilidad(
    abogadoId: string,
    fecha: string | Date,
    hora: string,
    citaIdExcluir?: string,
    manager?: EntityManager,
  ): Promise<void> {
    const horaNormalizada = hora.toString().substring(0, 5);
    const fechaString =
      typeof fecha === "string" ? fecha : fecha.toISOString().split("T")[0];

    const [year, month, day] = fechaString.split("-").map(Number);
    const fechaObj = new Date(year, month - 1, day);
    const diaSemana = fechaObj.getDay();

    if (diaSemana === 0 || diaSemana === 6) {
      throw new BadRequestException(
        "No se pueden programar citas los fines de semana (sábados o domingos)",
      );
    }

    await this.validarNoBloqueado(abogadoId, fechaString, horaNormalizada, manager);

    // Con `manager` la consulta participa en la transacción del llamador (ve lo que ya escribió en ella).
    const repositorio = manager ? manager.getRepository(Cita) : this.citaRepository;
    const citasDelDia = await repositorio.find({
      where: {
        abogadoId,
        fecha: fechaString,
        estado: In(["pendiente", "confirmada"]),
      },
    });

    const citaExistente = citasDelDia.find((cita) => {
      if (citaIdExcluir && cita.id === citaIdExcluir) {
        return false;
      }
      return citasSeSuperponen(cita.hora, horaNormalizada);
    });

    if (citaExistente) {
      throw new ConflictException(
        "Ya existe una cita para este abogado que se superpone con esa hora (cada cita dura 60 minutos)",
      );
    }
  }

  /**
   * El horario no cae en un bloqueo del abogado: uno de todo el día bloquea cualquier hora; uno con horas bloquea
   * si hora >= inicio y hora < fin, en cada día del rango. Participa en la transacción del llamador si hay `manager`.
   */
  private async validarNoBloqueado(
    abogadoId: string,
    fecha: string,
    hora: string,
    manager?: EntityManager,
  ): Promise<void> {
    const ejecutor = manager ?? this.citaRepository.manager;
    const filas: { motivo: string | null }[] = await ejecutor.query(
      `SELECT motivo FROM bloqueos_horario
        WHERE abogado_id = $1 AND $2::date BETWEEN fecha_inicio AND fecha_fin
          AND (hora_inicio IS NULL OR (
                $3::int < EXTRACT(EPOCH FROM hora_fin) / 60
            AND $3::int + $4::int > EXTRACT(EPOCH FROM hora_inicio) / 60))
        LIMIT 1`,
      [abogadoId, fecha, minutosDeHora(hora), DURACION_CITA_MIN],
    );
    if (filas.length > 0) {
      const motivo = filas[0].motivo;
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        codigo: "horario_bloqueado",
        message: `El abogado bloqueó ese horario${motivo ? ` (${motivo})` : ""}`,
      });
    }
  }
}
