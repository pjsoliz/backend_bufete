import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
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

  async create(createCitaDto: CreateCitaDto): Promise<Cita> {
    const { hoyStr, limite60DiasStr } = getFechaHoraBolivia();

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
      createCitaDto.abogadoId,
      createCitaDto.fecha,
      createCitaDto.hora,
    );

    await this.validateRelaciones(createCitaDto);

    const result = await this.citaRepository.query(
      `
      INSERT INTO citas (
        id, cliente_id, abogado_id, area_derecho_id, tipo_caso_id,
        tipo_cita_id, oficina_id, fecha, hora, descripcion,
        notas_adicionales, urgencia, origen, telefono_contacto,
        recordatorio_enviado, estado, creado_por_usuario_id, created_at, updated_at
      ) VALUES (
        gen_random_uuid(), $1, $2, $3, $4, $5, $6, $7::date, $8, $9, $10, $11, $12, $13, false, 'pendiente', $14, NOW(), NOW()
      ) RETURNING id
    `,
      [
        createCitaDto.clienteId,
        createCitaDto.abogadoId,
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
      ],
    );

    this.logger.log(`Cita creada exitosamente con ID: ${result[0].id}`);
    return await this.findOne(result[0].id);
  }

  async findAll(filterDto: FilterCitasDto): Promise<Cita[]> {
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

    if (filterDto.abogadoId) {
      query.andWhere("cita.abogadoId = :abogadoId", {
        abogadoId: filterDto.abogadoId,
      });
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

  async findOne(id: string): Promise<Cita> {
    const cita = await this.citaRepository.findOne({
      where: { id },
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

  async update(id: string, updateCitaDto: UpdateCitaDto): Promise<Cita> {
    const cita = await this.findOne(id);

    if (cita.estado === "cancelada" || cita.estado === "completada") {
      throw new BadRequestException(
        "No se puede editar una cita cancelada o completada",
      );
    }

    if (updateCitaDto.fecha || updateCitaDto.hora || updateCitaDto.abogadoId) {
      const abogadoId = updateCitaDto.abogadoId || cita.abogadoId;
      const fecha = updateCitaDto.fecha || cita.fecha;
      const hora = updateCitaDto.hora || cita.hora;

      await this.disponibilidadService.validateCitaDisponibilidad(
        abogadoId,
        fecha,
        hora,
        id,
      );
    }

    Object.assign(cita, updateCitaDto);
    return await this.citaRepository.save(cita);
  }

  async updateEstado(
    id: string,
    updateEstadoDto: UpdateEstadoCitaDto,
    usuarioId?: string,
  ): Promise<Cita> {
    const cita = await this.findOne(id);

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

  async remove(id: string, usuarioId?: string): Promise<{ message: string }> {
    const cita = await this.findOne(id);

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

  async findByAbogado(abogadoId: string): Promise<Cita[]> {
    return await this.citaRepository.find({
      where: { abogadoId },
      relations: ["cliente", "areaDerecho", "tipoCaso", "tipoCita", "oficina"],
      order: { fecha: "DESC", hora: "DESC" },
    });
  }

  async findByCliente(clienteId: string): Promise<Cita[]> {
    return await this.citaRepository.find({
      where: { clienteId },
      relations: ["abogado", "areaDerecho", "tipoCaso", "tipoCita", "oficina"],
      order: { fecha: "DESC", hora: "DESC" },
    });
  }

  async notificarCambioEstado(body: {
    citaId: string;
    estadoAnterior?: string;
    usuarioNombre?: string;
  }): Promise<{
    success: boolean;
    mensaje: string;
    data?: any;
    error?: string;
  }> {
    const cita = await this.findOne(body.citaId);

    const datosNotificacion = {
      cita_id: cita.id,
      estado: cita.estado,
      estado_anterior: body.estadoAnterior || "pendiente",
      cliente_nombre: cita.cliente?.nombreCompleto,
      cliente_telefono: cita.cliente?.telefono,
      cliente_telegram_id: cita.cliente?.userIdPlataforma,
      abogado_nombre: cita.abogado?.nombre,
      abogado_telegram_id: cita.abogado?.userIdTelegram,
      fecha: cita.fecha,
      hora: cita.hora,
      especialidad: cita.areaDerecho?.nombre,
      usuario_nombre: body.usuarioNombre || "Sistema",
      motivo_cancelacion: cita.motivoCancelacion || null,
    };

    const webhookUrl =
      process.env.N8N_WEBHOOK_NOTIFICACIONES ||
      "http://localhost:5678/webhook/notificar-cambio-estado";

    try {
      const response = await fetch(webhookUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(datosNotificacion),
      });

      const result = await response.json();
      return {
        success: true,
        mensaje: "Notificaciones enviadas",
        data: result,
      };
    } catch (error) {
      this.logger.error("Error al notificar cambio de estado:", error);
      return {
        success: false,
        mensaje: "Error al enviar notificaciones",
        error: (error as any).message,
      };
    }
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

  private async validateRelaciones(
    createCitaDto: CreateCitaDto,
  ): Promise<void> {
    const cliente = await this.clienteRepository.findOne({
      where: { id: createCitaDto.clienteId },
    });

    if (!cliente) {
      throw new NotFoundException("Cliente no encontrado");
    }

    const abogado = await this.abogadoRepository.findOne({
      where: { id: createCitaDto.abogadoId },
    });

    if (!abogado) {
      throw new NotFoundException("Abogado no encontrado");
    }

    if (!abogado.activo) {
      throw new BadRequestException("El abogado seleccionado no está activo");
    }
  }
}
