import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, Not, Repository } from "typeorm";
import { ESTADO_ADMISION } from "../../common/utils/admision";
import { Caso } from "../../entities/caso.entity";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import {
  asegurarMismoResponsable,
  asignarSiSinResponsable,
  CITAS_POR_ATENDER,
} from "../../common/utils/cliente-responsable";
import { Alcance } from "../../common/utils/alcance";
import { soloDefinidos } from "../../common/utils/solo-definidos";
import { Cita } from "../../entities/cita.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import {
  CreateCitaDto,
  FilterCitasDto,
  UpdateCitaDto,
  UpdateEstadoCitaDto,
} from "./dto/cita.dto";
import { DisponibilidadService } from "./disponibilidad.service";
import { getFechaHoraBolivia } from "./citas.constants";

@Injectable()
export class CitasService {
  private readonly logger = new Logger(CitasService.name);

  constructor(
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
    private readonly disponibilidadService: DisponibilidadService,
  ) {}

  async create(createCitaDto: CreateCitaDto, alcance: Alcance): Promise<Cita> {
    const abogadoId = alcance ?? createCitaDto.abogadoId;
    if (!abogadoId) {
      throw new BadRequestException("El abogado es requerido");
    }
    // Mismo candado por abogado y día que la admisión ampliada: dos altas simultáneas no toman la misma hora.
    const id = await this.citaRepository.manager.transaction(async (em) => {
      if (createCitaDto.casoId) {
        await this.validarCasoDeCita(em, createCitaDto.casoId, createCitaDto.clienteId, abogadoId, alcance);
      }
      return this.crearEnTransaccion(em, createCitaDto, abogadoId, alcance, createCitaDto.casoId ?? null);
    });
    return await this.findOne(id, alcance);
  }

  /**
   * Crea la cita dentro de la transacción `em` del llamador (la admisión ampliada: cliente, caso y cita en un solo
   * paso). Mismas reglas que `create`: fecha no pasada ni a más de 60 días, día hábil, sin choque de horario y cliente
   * del mismo abogado. Devuelve el id; la cita queda ligada a `casoId`.
   */
  async crearEnTransaccion(
    em: EntityManager,
    dto: CreateCitaDto,
    abogadoId: string,
    alcance: Alcance,
    casoId: string | null,
  ): Promise<string> {
    // Candado por abogado y día: dos peticiones simultáneas no pueden tomar la misma hora.
    await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`cita:${abogadoId}:${dto.fecha}`]);
    const id = await this.insertar(em, dto, abogadoId, alcance, casoId);
    this.logger.log(`Cita creada exitosamente con ID: ${id}`);
    return id;
  }

  private async insertar(
    manager: EntityManager,
    createCitaDto: CreateCitaDto,
    abogadoId: string,
    alcance: Alcance,
    casoId: string | null,
  ): Promise<string> {
    const { hoyStr, limite60DiasStr } = getFechaHoraBolivia();

    if (!esFechaReal(createCitaDto.fecha)) {
      throw new BadRequestException("La fecha de la cita no es una fecha válida");
    }
    if (createCitaDto.fecha < hoyStr) {
      throw new BadRequestException(
        "No se puede crear una cita en una fecha pasada",
      );
    }

    if (createCitaDto.fecha > limite60DiasStr) {
      throw new BadRequestException(
        "No se puede crear una cita con más de 60 días de anticipación",
      );
    }

    createCitaDto.origen = createCitaDto.origen || "panel_web";

    await this.disponibilidadService.validateCitaDisponibilidad(
      abogadoId,
      createCitaDto.fecha,
      createCitaDto.hora,
      undefined,
      manager,
    );

    await this.validateRelaciones(createCitaDto.clienteId, abogadoId, alcance, manager);

    const result = await manager.query(
      `
      INSERT INTO citas (
        id, cliente_id, abogado_id, area_derecho_id, tipo_caso_id,
        tipo_cita_id, oficina_id, fecha, hora, descripcion,
        notas_adicionales, urgencia, origen, telefono_contacto,
        recordatorio_enviado, estado, creado_por_usuario_id, caso_id, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13, false, 'pendiente', $14, $15, NOW(), NOW()
      ) RETURNING id
    `,
      [
        createCitaDto.clienteId,
        abogadoId,
        createCitaDto.areaDerechoId,
        createCitaDto.tipoCasoId,
        createCitaDto.tipoCitaId || null,
        createCitaDto.oficinaId || null,
        createCitaDto.fecha,
        createCitaDto.hora,
        createCitaDto.descripcion || null,
        createCitaDto.notasAdicionales || null,
        createCitaDto.urgencia || "media",
        createCitaDto.origen,
        createCitaDto.telefonoContacto || null,
        createCitaDto.creadoPorUsuarioId || null,
        casoId,
      ],
    );

    await asignarSiSinResponsable(
      manager.getRepository(Cliente),
      createCitaDto.clienteId,
      abogadoId,
    );

    return result[0].id;
  }

  async findAll(filterDto: FilterCitasDto, alcance: Alcance): Promise<Cita[]> {
    const query = this.citaRepository
      .createQueryBuilder("cita")
      .leftJoinAndSelect("cita.cliente", "cliente")
      .leftJoinAndSelect("cita.abogado", "abogado")
      .leftJoinAndSelect("cita.areaDerecho", "areaDerecho")
      .leftJoinAndSelect("cita.tipoCaso", "tipoCaso")
      .leftJoinAndSelect("cita.tipoCita", "tipoCita")
      .leftJoinAndSelect("cita.oficina", "oficina")
      .leftJoinAndSelect("cita.creadoPorUsuario", "creadoPorUsuario");

    if (filterDto.fechaInicio && filterDto.fechaFin) {
      query.andWhere("cita.fecha >= :fechaInicio AND cita.fecha <= :fechaFin", {
        fechaInicio: filterDto.fechaInicio,
        fechaFin: filterDto.fechaFin,
      });
    }

    if (filterDto.estado) {
      query.andWhere("cita.estado = :estado", { estado: filterDto.estado });
    }

    const abogadoId = alcance ?? filterDto.abogadoId;
    if (abogadoId) {
      query.andWhere("cita.abogadoId = :abogadoId", { abogadoId });
    }

    if (filterDto.clienteId) {
      query.andWhere("cita.clienteId = :clienteId", {
        clienteId: filterDto.clienteId,
      });
    }

    if (filterDto.origen) {
      query.andWhere("cita.origen = :origen", { origen: filterDto.origen });
    }

    if (filterDto.urgencia) {
      query.andWhere("cita.urgencia = :urgencia", {
        urgencia: filterDto.urgencia,
      });
    }

    if (filterDto.busqueda) {
      query.andWhere(
        "(cliente.nombreCompleto ILIKE :busqueda OR abogado.nombre ILIKE :busqueda)",
        { busqueda: `%${filterDto.busqueda}%` },
      );
    }

    query.orderBy("cita.fecha", "DESC").addOrderBy("cita.hora", "DESC");

    return await query.getMany();
  }

  /** Una cita ajena responde 404 para no revelar que existe. */
  async findOne(id: string, alcance: Alcance): Promise<Cita> {
    const cita = await this.citaRepository.findOne({
      where: alcance ? { id, abogadoId: alcance } : { id },
      relations: [
        "cliente",
        "abogado",
        "areaDerecho",
        "tipoCaso",
        "tipoCita",
        "oficina",
        "creadoPorUsuario",
        "canceladaPorUsuario",
      ],
    });

    if (!cita) {
      throw new NotFoundException(`Cita con ID ${id} no encontrada`);
    }

    return cita;
  }

  async update(
    id: string,
    updateCitaDto: UpdateCitaDto,
    alcance: Alcance,
  ): Promise<Cita> {
    const cita = await this.findOne(id, alcance);
    if (
      alcance &&
      updateCitaDto.abogadoId &&
      updateCitaDto.abogadoId !== alcance
    ) {
      throw new BadRequestException(
        "Solo el administrador puede cambiar el abogado de la cita",
      );
    }

    if (cita.estado === "cancelada" || cita.estado === "completada") {
      throw new BadRequestException(
        "No se puede editar una cita cancelada o completada",
      );
    }

    const cambiaAbogado =
      !!updateCitaDto.abogadoId && updateCitaDto.abogadoId !== cita.abogadoId;
    if (cambiaAbogado) {
      asegurarMismoResponsable(cita.cliente, updateCitaDto.abogadoId);
      await asegurarAbogadoActivo(
        this.abogadoRepository,
        updateCitaDto.abogadoId,
      );
    }

    if (updateCitaDto.casoId) {
      // El caso debe ser del abogado que quedará con la cita y del cliente de la cita.
      await this.validarCasoDeCita(
        this.citaRepository.manager,
        updateCitaDto.casoId,
        cita.clienteId,
        updateCitaDto.abogadoId || cita.abogadoId,
        alcance,
      );
    }

    const abogadoId = updateCitaDto.abogadoId || cita.abogadoId;
    const fecha = updateCitaDto.fecha || cita.fecha;
    const hora = updateCitaDto.hora || cita.hora;
    // Solo si cambia fecha, hora o abogado: así se puede editar (notas, descripción...) una cita que quedó dentro de
    // un bloqueo creado con «forzar».
    const cambiaHorario =
      cambiaAbogado ||
      String(fecha) !== String(cita.fecha) ||
      String(hora).substring(0, 5) !== String(cita.hora).substring(0, 5);
    if (cambiaHorario) {
      await this.disponibilidadService.validateCitaDisponibilidad(
        abogadoId,
        fecha,
        hora,
        id,
      );
    }

    // Si cambia el abogado y el caso ligado no es del nuevo abogado, la cita se desliga del caso.
    let desligarCaso = false;
    if (cambiaAbogado && cita.casoId && updateCitaDto.casoId === undefined) {
      const caso = await this.citaRepository.manager
        .getRepository(Caso)
        .findOne({ where: { id: cita.casoId }, select: { id: true, abogadoId: true } });
      desligarCaso = !caso || caso.abogadoId !== updateCitaDto.abogadoId;
    }

    // update() y no save(): con las relaciones cargadas, save() ignora el cambio de ids
    const cambios: Partial<Cita> = soloDefinidos(updateCitaDto);
    if (desligarCaso) cambios.casoId = null;
    if (Object.keys(cambios).length > 0) {
      await this.citaRepository.update(id, cambios);
    }
    if (cambiaAbogado) {
      await asignarSiSinResponsable(
        this.clienteRepository,
        cita.clienteId,
        updateCitaDto.abogadoId,
      );
    }
    return await this.findOne(id, alcance);
  }

  async updateEstado(
    id: string,
    updateEstadoDto: UpdateEstadoCitaDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<Cita> {
    const cita = await this.findOne(id, alcance);

    const reactiva =
      !CITAS_POR_ATENDER.includes(cita.estado) &&
      CITAS_POR_ATENDER.includes(updateEstadoDto.estado);
    if (reactiva) {
      // Solo el responsable del cliente, y sin pisar otra cita de su agenda
      asegurarMismoResponsable(cita.cliente, cita.abogadoId);
      try {
        await this.disponibilidadService.validateCitaDisponibilidad(
          cita.abogadoId,
          cita.fecha,
          cita.hora,
          id,
        );
      } catch (error) {
        if (error instanceof ConflictException) {
          const cuerpo = error.getResponse();
          if (typeof cuerpo === "object" && cuerpo !== null && (cuerpo as { codigo?: string }).codigo === "horario_bloqueado") {
            throw new ConflictException({
              ...cuerpo,
              message: `No se puede reactivar la cita: ${error.message.charAt(0).toLowerCase()}${error.message.slice(1)}. Elimina el bloqueo o reprograma la cita.`,
            });
          }
        }
        throw error;
      }
      await asignarSiSinResponsable(
        this.clienteRepository,
        cita.clienteId,
        cita.abogadoId,
      );
    }

    cita.estado = updateEstadoDto.estado;

    if (updateEstadoDto.estado === "cancelada") {
      cita.motivoCancelacion = updateEstadoDto.motivoCancelacion;
      cita.fechaCancelacion = new Date();
      if (usuarioId) {
        cita.canceladaPorUsuarioId = usuarioId;
      }
    }

    return await this.citaRepository.save(cita);
  }

  async remove(
    id: string,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<{ message: string }> {
    const cita = await this.findOne(id, alcance);

    if (cita.estado === "completada") {
      throw new BadRequestException("No se puede cancelar una cita completada");
    }

    cita.estado = "cancelada";
    cita.fechaCancelacion = new Date();
    if (usuarioId) {
      cita.canceladaPorUsuarioId = usuarioId;
    }

    await this.citaRepository.save(cita);
    return { message: "Cita cancelada exitosamente" };
  }

  async findByAbogado(abogadoId: string, alcance: Alcance): Promise<Cita[]> {
    if (alcance && abogadoId !== alcance) {
      throw new NotFoundException("Abogado no encontrado");
    }
    return await this.citaRepository.find({
      where: { abogadoId },
      relations: ["cliente", "areaDerecho", "tipoCaso", "tipoCita", "oficina"],
      order: { fecha: "DESC", hora: "DESC" },
    });
  }

  async findByCliente(clienteId: string, alcance: Alcance): Promise<Cita[]> {
    if (alcance) {
      await this.asegurarClientePropio(clienteId, alcance);
    }
    return await this.citaRepository.find({
      where: alcance ? { clienteId, abogadoId: alcance } : { clienteId },
      relations: ["abogado", "areaDerecho", "tipoCaso", "tipoCita", "oficina"],
      order: { fecha: "DESC", hora: "DESC" },
    });
  }

  async cancelarCitasPendientesVencidas(): Promise<{ canceladas: number }> {
    const { hoyStr, horaStr } = getFechaHoraBolivia();
    this.logger.log(
      `Auto-cancelación ejecutada a las ${hoyStr} ${horaStr} (Bolivia)`,
    );

    const citasVencidas = await this.citaRepository.query(
      `
      SELECT id, fecha, hora FROM citas
      WHERE estado = 'pendiente'
        AND (
          fecha < $1
          OR (fecha = $1 AND hora < $2)
        )
    `,
      [hoyStr, horaStr],
    );

    if (citasVencidas.length === 0) {
      this.logger.log("No hay citas pendientes vencidas");
      return { canceladas: 0 };
    }

    const ids = citasVencidas.map((c: any) => c.id);

    await this.citaRepository.query(
      `
      UPDATE citas
      SET
        estado = 'cancelada',
        motivo_cancelacion = 'Cancelada automáticamente por no confirmar antes de la hora de la cita',
        fecha_cancelacion = NOW(),
        updated_at = NOW()
      WHERE id = ANY($1::uuid[])
    `,
      [ids],
    );

    this.logger.warn(`Auto-canceladas ${ids.length} citas pendientes vencidas`);
    return { canceladas: ids.length };
  }

  /**
   * El caso ligado a una cita: 404 si no existe, es una admisión o es de otro abogado (para un abogado); 400 si no es del
   * mismo cliente o del mismo abogado que la cita.
   */
  private async validarCasoDeCita(
    manager: EntityManager,
    casoId: string,
    clienteId: string,
    abogadoId: string,
    alcance: Alcance,
  ): Promise<void> {
    const caso = await manager.getRepository(Caso).findOne({
      where: { id: casoId, estado: Not(ESTADO_ADMISION) },
      select: { id: true, clienteId: true, abogadoId: true },
    });
    if (!caso || (alcance && caso.abogadoId !== alcance)) {
      throw new NotFoundException("Caso no encontrado");
    }
    if (caso.clienteId !== clienteId) {
      throw new BadRequestException("El caso no es del cliente de la cita");
    }
    if (caso.abogadoId !== abogadoId) {
      throw new BadRequestException("El caso no es del abogado de la cita");
    }
  }

  private async asegurarClientePropio(
    clienteId: string,
    alcance: Alcance,
    manager?: EntityManager,
  ): Promise<Cliente> {
    const repositorio = manager ? manager.getRepository(Cliente) : this.clienteRepository;
    const cliente = await repositorio.findOne({
      where: alcance
        ? { id: clienteId, abogadoId: alcance }
        : { id: clienteId },
    });

    if (!cliente) {
      throw new NotFoundException("Cliente no encontrado");
    }
    return cliente;
  }

  private async validateRelaciones(
    clienteId: string,
    abogadoId: string,
    alcance: Alcance,
    manager?: EntityManager,
  ): Promise<void> {
    const cliente = await this.asegurarClientePropio(clienteId, alcance, manager);

    await asegurarAbogadoActivo(
      manager ? manager.getRepository(Abogado) : this.abogadoRepository,
      abogadoId,
    );
    asegurarMismoResponsable(cliente, abogadoId);
  }
}

/** `YYYY-MM-DD` que existe en el calendario (rechaza el 31 de febrero, que `Date` desplazaría a marzo). */
export function esFechaReal(fecha: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m) return false;
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() === Number(m[2]) - 1 && d.getUTCDate() === Number(m[3]);
}
