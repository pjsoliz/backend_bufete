import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, In, Repository } from "typeorm";
import { Cita } from "../../entities/cita.entity";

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
      return cita.hora.toString().substring(0, 5) === horaNormalizada;
    });

    if (citaExistente) {
      throw new ConflictException(
        "Ya existe una cita para este abogado en la fecha y hora especificadas",
      );
    }
  }
}
