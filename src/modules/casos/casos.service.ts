import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import {
  CreateActuacionDto,
  CreateCasoDto,
  FilterCasosDto,
  UpdateCasoDto,
  UpdateEstadoCasoDto,
} from "./dto/caso.dto";

@Injectable()
export class CasosService {
  constructor(
    @InjectRepository(Caso)
    private readonly casoRepository: Repository<Caso>,
    @InjectRepository(CasoActuacion)
    private readonly actuacionRepository: Repository<CasoActuacion>,
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  private async generarCodigoCaso(): Promise<string> {
    const year = new Date().getFullYear();
    const count = await this.casoRepository.count();
    const correlativo = String(count + 1).padStart(4, "0");
    return `CASO-${year}-${correlativo}`;
  }

  async create(dto: CreateCasoDto, usuarioId?: string): Promise<Caso> {
    const cliente = await this.clienteRepository.findOne({
      where: { id: dto.clienteId },
    });
    if (!cliente) throw new NotFoundException("Cliente no encontrado");

    const abogado = await this.abogadoRepository.findOne({
      where: { id: dto.abogadoId },
    });
    if (!abogado) throw new NotFoundException("Abogado no encontrado");
    if (!abogado.activo) {
      throw new BadRequestException("El abogado seleccionado no está activo");
    }

    const codigoCaso = await this.generarCodigoCaso();
    const hoy = new Date().toISOString().split("T")[0];

    const caso = this.casoRepository.create({
      codigoCaso,
      titulo: dto.titulo.trim(),
      descripcion: dto.descripcion?.trim() ?? null,
      clienteId: dto.clienteId,
      abogadoId: dto.abogadoId,
      areaDerechoId: dto.areaDerechoId ?? null,
      tipoCasoId: dto.tipoCasoId ?? null,
      citaOrigenId: dto.citaOrigenId ?? null,
      estado: dto.estado ?? "en_evaluacion",
      etapaProcesal: dto.etapaProcesal ?? "inicio",
      prioridad: dto.prioridad ?? "media",
      nurej: dto.nurej?.trim() ?? null,
      juzgado: dto.juzgado?.trim() ?? null,
      fechaInicio: dto.fechaInicio ?? hoy,
      fechaProximoVencimiento: dto.fechaProximoVencimiento ?? null,
      creadoPorUsuarioId: usuarioId ?? null,
    });

    const guardado = await this.casoRepository.save(caso);

    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId: guardado.id,
        tipo: "creacion",
        titulo: "Apertura de expediente",
        descripcion: `Caso ${codigoCaso} registrado para ${cliente.nombreCompleto}.`,
        usuarioId: usuarioId ?? null,
      }),
    );

    return this.findOne(guardado.id);
  }

  async findAll(filterDto: FilterCasosDto): Promise<Caso[]> {
    const query = this.casoRepository
      .createQueryBuilder("caso")
      .leftJoinAndSelect("caso.cliente", "cliente")
      .leftJoinAndSelect("caso.abogado", "abogado")
      .leftJoinAndSelect("caso.areaDerecho", "areaDerecho")
      .leftJoinAndSelect("caso.tipoCaso", "tipoCaso");

    if (filterDto.estado) {
      query.andWhere("caso.estado = :estado", { estado: filterDto.estado });
    }
    if (filterDto.prioridad) {
      query.andWhere("caso.prioridad = :prioridad", {
        prioridad: filterDto.prioridad,
      });
    }
    if (filterDto.abogadoId) {
      query.andWhere("caso.abogadoId = :abogadoId", {
        abogadoId: filterDto.abogadoId,
      });
    }
    if (filterDto.clienteId) {
      query.andWhere("caso.clienteId = :clienteId", {
        clienteId: filterDto.clienteId,
      });
    }
    if (filterDto.busqueda) {
      query.andWhere(
        "(caso.titulo ILIKE :b OR caso.codigoCaso ILIKE :b OR caso.nurej ILIKE :b OR cliente.nombreCompleto ILIKE :b)",
        { b: `%${filterDto.busqueda}%` },
      );
    }

    query.orderBy("caso.createdAt", "DESC");
    return query.getMany();
  }

  async findOne(id: string): Promise<Caso> {
    const caso = await this.casoRepository.findOne({
      where: { id },
      relations: [
        "cliente",
        "abogado",
        "areaDerecho",
        "tipoCaso",
        "documentos",
        "actuaciones",
      ],
      order: {
        actuaciones: { createdAt: "DESC" },
        documentos: { createdAt: "DESC" },
      },
    });
    if (!caso) throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    return caso;
  }

  async update(
    id: string,
    dto: UpdateCasoDto,
    usuarioId?: string,
  ): Promise<Caso> {
    const caso = await this.findOne(id);
    Object.assign(caso, dto);
    await this.casoRepository.save(caso);

    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId: id,
        tipo: "nota",
        titulo: "Expediente actualizado",
        descripcion: "Se modificaron los datos generales del caso.",
        usuarioId: usuarioId ?? null,
      }),
    );

    return this.findOne(id);
  }

  async updateEstado(
    id: string,
    dto: UpdateEstadoCasoDto,
    usuarioId?: string,
  ): Promise<Caso> {
    const caso = await this.findOne(id);
    const estadoAnterior = caso.estado;
    caso.estado = dto.estado;
    if (dto.etapaProcesal) {
      caso.etapaProcesal = dto.etapaProcesal;
    }
    await this.casoRepository.save(caso);

    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId: id,
        tipo: "cambio_estado",
        titulo: `Estado actualizado: ${estadoAnterior} → ${dto.estado}`,
        descripcion: dto.nota?.trim() || null,
        usuarioId: usuarioId ?? null,
      }),
    );

    return this.findOne(id);
  }

  async addActuacion(
    id: string,
    dto: CreateActuacionDto,
    usuarioId?: string,
  ): Promise<CasoActuacion> {
    await this.findOne(id);
    const actuacion = this.actuacionRepository.create({
      casoId: id,
      tipo: dto.tipo,
      titulo: dto.titulo.trim(),
      descripcion: dto.descripcion?.trim() ?? null,
      usuarioId: usuarioId ?? null,
    });
    return this.actuacionRepository.save(actuacion);
  }

  async remove(id: string): Promise<{ message: string }> {
    const caso = await this.findOne(id);
    await this.casoRepository.remove(caso);
    return { message: "Caso eliminado exitosamente" };
  }
}
