import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Abogado } from "../../entities/abogado.entity";
import { BloqueoHorario } from "../../entities/bloqueo-horario.entity";
import { DURACION_CITA_MIN, getFechaHoraBolivia } from "../citas/citas.constants";
import { esFechaReal } from "../citas/citas.service";
import { BloqueoRespuesta, CreateBloqueoDto, FilterBloqueosDto } from "./dto/bloqueo.dto";

const MAX_DIAS_CONSULTA = 400;
const MAX_DIAS_BLOQUEO = 90;
const MS_DIA = 24 * 60 * 60 * 1000;

/** Días entre dos fechas `YYYY-MM-DD` (0 si son la misma). */
function diasEntre(desde: string, hasta: string): number {
  return Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA);
}

const aHoraCorta = (hora: string | null): string | null => (hora ? hora.substring(0, 5) : null);

function aRespuesta(b: BloqueoHorario): BloqueoRespuesta {
  return {
    id: b.id,
    abogadoId: b.abogadoId,
    fechaInicio: b.fechaInicio,
    fechaFin: b.fechaFin,
    horaInicio: aHoraCorta(b.horaInicio),
    horaFin: aHoraCorta(b.horaFin),
    todoElDia: b.horaInicio === null,
    motivo: b.motivo,
    createdAt: b.createdAt,
  };
}

interface CitaEnConflicto {
  id: string;
  fecha: string;
  hora: string;
  cliente: string;
}

@Injectable()
export class BloqueosService {
  private readonly logger = new Logger(BloqueosService.name);

  constructor(
    @InjectRepository(BloqueoHorario)
    private readonly repositorio: Repository<BloqueoHorario>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  /** Bloqueos que se superponen con [desde, hasta]. Un abogado solo ve los suyos. */
  async listar(filtro: FilterBloqueosDto, alcance: Alcance): Promise<BloqueoRespuesta[]> {
    if (!esFechaReal(filtro.desde) || !esFechaReal(filtro.hasta)) {
      throw new BadRequestException("Las fechas del rango no son válidas");
    }
    const dias = diasEntre(filtro.desde, filtro.hasta);
    if (dias < 0) throw new BadRequestException("hasta no puede ser anterior a desde");
    if (dias > MAX_DIAS_CONSULTA) {
      throw new BadRequestException(`El rango no puede superar ${MAX_DIAS_CONSULTA} días`);
    }
    const abogadoId = alcance ?? filtro.abogadoId;
    const consulta = this.repositorio
      .createQueryBuilder("b")
      .where("b.fechaInicio <= :hasta AND b.fechaFin >= :desde", { desde: filtro.desde, hasta: filtro.hasta });
    if (abogadoId) consulta.andWhere("b.abogadoId = :abogadoId", { abogadoId });
    const filas = await consulta.orderBy("b.fechaInicio", "ASC").addOrderBy("b.horaInicio", "ASC").getMany();
    return filas.map(aRespuesta);
  }

  async crear(dto: CreateBloqueoDto, alcance: Alcance, usuarioId: string): Promise<BloqueoRespuesta> {
    const abogadoId = alcance ?? dto.abogadoId;
    if (!abogadoId) throw new BadRequestException("El abogado es requerido");
    this.validar(dto);
    if (!alcance && !(await this.abogadoRepository.exists({ where: { id: abogadoId } }))) {
      throw new BadRequestException("El abogado no existe");
    }

    // Candado por abogado y día (el mismo que toma el alta de citas): una cita simultánea espera a este bloqueo
    // o se rechaza al verlo. Se toman en orden de fecha para no cruzarse con otra transacción.
    const guardado = await this.repositorio.manager.transaction(async (em) => {
      for (let i = 0, dias = diasEntre(dto.fechaInicio, dto.fechaFin); i <= dias; i++) {
        const fecha = new Date(Date.parse(`${dto.fechaInicio}T00:00:00Z`) + i * MS_DIA).toISOString().split("T")[0];
        await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`cita:${abogadoId}:${fecha}`]);
      }
      if (dto.forzar !== true) {
        const citas = await this.citasEnConflicto(em, abogadoId, dto);
        if (citas.length > 0) {
          throw new ConflictException({
            statusCode: 409,
            error: "Conflict",
            codigo: "bloqueo_con_citas",
            message: `Hay ${citas.length} cita(s) pendientes o confirmadas en ese horario. Confirma para bloquear igual.`,
            citas,
          });
        }
      }
      return em.getRepository(BloqueoHorario).save(
        em.getRepository(BloqueoHorario).create({
          abogadoId,
          fechaInicio: dto.fechaInicio,
          fechaFin: dto.fechaFin,
          horaInicio: dto.horaInicio ?? null,
          horaFin: dto.horaFin ?? null,
          motivo: dto.motivo?.trim() || null,
          creadoPorUsuarioId: usuarioId,
        }),
      );
    });
    this.logger.log(`Bloqueo ${guardado.id} creado para el abogado ${abogadoId} por el usuario ${usuarioId}`);
    return aRespuesta(guardado);
  }

  /** Un bloqueo ajeno responde 404 para no revelar que existe. */
  async eliminar(id: string, alcance: Alcance, usuarioId: string): Promise<void> {
    const bloqueo = await this.repositorio.findOne({ where: alcance ? { id, abogadoId: alcance } : { id } });
    if (!bloqueo) throw new NotFoundException("Bloqueo no encontrado");
    await this.repositorio.delete(id);
    this.logger.log(`Bloqueo ${id} eliminado (abogado ${bloqueo.abogadoId}) por el usuario ${usuarioId}`);
  }

  private validar(dto: CreateBloqueoDto): void {
    if (!esFechaReal(dto.fechaInicio) || !esFechaReal(dto.fechaFin)) {
      throw new BadRequestException("Las fechas del bloqueo no son válidas");
    }
    if (dto.fechaInicio < getFechaHoraBolivia().hoyStr) {
      throw new BadRequestException("No se puede bloquear una fecha pasada");
    }
    const dias = diasEntre(dto.fechaInicio, dto.fechaFin);
    if (dias < 0) throw new BadRequestException("fechaFin no puede ser anterior a fechaInicio");
    if (dias + 1 > MAX_DIAS_BLOQUEO) {
      throw new BadRequestException(`El bloqueo no puede superar ${MAX_DIAS_BLOQUEO} días`);
    }
    if ((dto.horaInicio === undefined) !== (dto.horaFin === undefined)) {
      throw new BadRequestException("Indica la hora de inicio y la de fin, o ninguna para bloquear el día completo");
    }
    if (dto.horaInicio !== undefined && dto.horaFin !== undefined && dto.horaFin <= dto.horaInicio) {
      throw new BadRequestException("La hora de fin debe ser posterior a la de inicio");
    }
  }

  /** Citas pendientes o confirmadas del abogado que caerían dentro del bloqueo. */
  private async citasEnConflicto(em: EntityManager, abogadoId: string, dto: CreateBloqueoDto): Promise<CitaEnConflicto[]> {
    return em.query(
      `SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora, 'HH24:MI') AS hora,
              cl.nombre_completo AS cliente
         FROM citas c JOIN clientes cl ON cl.id = c.cliente_id
        WHERE c.abogado_id = $1
          AND c.estado IN ('pendiente', 'confirmada')
          AND c.fecha BETWEEN $2::date AND $3::date
          AND ($4::time IS NULL OR (
                EXTRACT(EPOCH FROM c.hora) / 60 < EXTRACT(EPOCH FROM $5::time) / 60
            AND EXTRACT(EPOCH FROM c.hora) / 60 + $6::int > EXTRACT(EPOCH FROM $4::time) / 60))
        ORDER BY c.fecha, c.hora`,
      [abogadoId, dto.fechaInicio, dto.fechaFin, dto.horaInicio ?? null, dto.horaFin ?? null, DURACION_CITA_MIN],
    );
  }
}
