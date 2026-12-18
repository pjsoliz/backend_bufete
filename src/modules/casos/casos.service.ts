import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { EntityManager, QueryFailedError, Repository } from "typeorm";
import { QueryDeepPartialEntity } from "typeorm/query-builder/QueryPartialEntity";
import { ESTADO_ADMISION, SIN_ADMISIONES } from "../../common/utils/admision";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import { borrarArchivosDeCasos } from "../../common/utils/almacenamiento-documentos";
import {
  asegurarMismoResponsable,
  asignarSiSinResponsable,
  CASOS_CERRADOS,
} from "../../common/utils/cliente-responsable";
import { Alcance } from "../../common/utils/alcance";
import { soloDefinidos } from "../../common/utils/solo-definidos";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { COLUMNAS_RESUMEN } from "../documentos/dto/documento.dto";
import { cargarResumenAnonimizacion } from "../documentos/estado-anonimizacion";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import { Cita } from "../../entities/cita.entity";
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
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
  ) {}

  /**
   * Siguiente código CASO-AAAA-NNNN del año en curso (Bolivia), a partir del mayor
   * correlativo existente. Contar filas fallaba al borrar casos (código repetido).
   */
  async generarCodigoCaso(manager?: EntityManager): Promise<string> {
    const anio = getFechaHoraBolivia().hoyStr.slice(0, 4);
    const prefijo = `CASO-${anio}-`;
    const fila = await (manager ?? this.casoRepository.manager)
      .createQueryBuilder(Caso, "caso")
      .select(
        "MAX(CAST(SUBSTRING(caso.codigoCaso FROM :patron) AS INTEGER))",
        "maximo",
      )
      .where("caso.codigoCaso LIKE :prefijo", { prefijo: `${prefijo}%` })
      .setParameter("patron", "^CASO-[0-9]{4}-([0-9]+)$")
      .getRawOne<{ maximo: number | string | null }>();
    const siguiente = Number(fila?.maximo ?? 0) + 1;
    return `${prefijo}${String(siguiente).padStart(4, "0")}`;
  }

  /** Violación de la unicidad de `codigo_caso` (otra alta simultánea tomó el mismo código). */
  private esCodigoRepetido(error: unknown): boolean {
    const driver = (
      error instanceof QueryFailedError ? error.driverError : undefined
    ) as { code?: string; constraint?: string; detail?: string } | undefined;
    return (
      driver?.code === "23505" &&
      `${driver.constraint ?? ""} ${driver.detail ?? ""}`
        .toLowerCase()
        .includes("codigo_caso")
    );
  }

  /**
   * Da su código definitivo CASO-AAAA-NNNN a un caso ya guardado (la admisión al confirmarse) y le aplica `datos`,
   * dentro de la transacción de `manager`. Cada intento va en un punto de guardado, para poder reintentar tras
   * una colisión de código sin abortar la transacción; mismo reintento que `guardarConCodigoUnico`.
   */
  async asignarCodigoDefinitivo(
    manager: EntityManager,
    casoId: string,
    datos: QueryDeepPartialEntity<Caso>,
  ): Promise<string> {
    const INTENTOS = 3;
    for (let intento = 1; ; intento++) {
      const codigoCaso = await this.generarCodigoCaso(manager);
      try {
        await manager.transaction(async (punto) => {
          await punto.update(Caso, { id: casoId }, { ...datos, codigoCaso });
        });
        return codigoCaso;
      } catch (error) {
        if (!this.esCodigoRepetido(error)) throw error;
        if (intento >= INTENTOS) {
          throw new ConflictException(
            "No se pudo asignar un código al caso. Intenta de nuevo.",
          );
        }
      }
    }
  }

  /** Guarda el caso con un código nuevo; reintenta si otro alta simultánea tomó el mismo. */
  private async guardarConCodigoUnico(
    datos: Omit<Partial<Caso>, "codigoCaso">,
  ): Promise<Caso> {
    const INTENTOS = 3;
    for (let intento = 1; ; intento++) {
      const codigoCaso = await this.generarCodigoCaso();
      try {
        return await this.casoRepository.save(
          this.casoRepository.create({ ...datos, codigoCaso }),
        );
      } catch (error) {
        if (!this.esCodigoRepetido(error)) throw error;
        if (intento >= INTENTOS) {
          throw new ConflictException(
            "No se pudo asignar un código al caso. Intenta de nuevo.",
          );
        }
      }
    }
  }

  async create(
    dto: CreateCasoDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<Caso> {
    const abogadoId = alcance ?? dto.abogadoId;
    if (!abogadoId) throw new BadRequestException("El abogado es requerido");

    const cliente = await this.buscarCliente(dto.clienteId, alcance);
    asegurarMismoResponsable(cliente, abogadoId);
    if (dto.citaOrigenId) {
      await this.asegurarCitaOrigen(dto.citaOrigenId, dto.clienteId, abogadoId);
    }

    await asegurarAbogadoActivo(this.abogadoRepository, abogadoId);

    const hoy = getFechaHoraBolivia().hoyStr;

    const guardado = await this.guardarConCodigoUnico({
      titulo: dto.titulo.trim(),
      descripcion: dto.descripcion?.trim() ?? null,
      clienteId: dto.clienteId,
      abogadoId,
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
    const codigoCaso = guardado.codigoCaso;

    await asignarSiSinResponsable(
      this.clienteRepository,
      dto.clienteId,
      abogadoId,
    );

    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId: guardado.id,
        tipo: "creacion",
        titulo: "Apertura de expediente",
        descripcion: `Caso ${codigoCaso} registrado para ${cliente.nombreCompleto}.`,
        usuarioId: usuarioId ?? null,
      }),
    );

    return this.findOne(guardado.id, alcance);
  }

  async findAll(filterDto: FilterCasosDto, alcance: Alcance): Promise<Caso[]> {
    const query = this.casoRepository
      .createQueryBuilder("caso")
      .leftJoinAndSelect("caso.cliente", "cliente")
      .leftJoinAndSelect("caso.abogado", "abogado")
      .leftJoinAndSelect("caso.areaDerecho", "areaDerecho")
      .leftJoinAndSelect("caso.tipoCaso", "tipoCaso")
      // Una admisión es un borrador de `/admisiones`: nunca aparece en los casos.
      .where("caso.estado <> :admision", { admision: ESTADO_ADMISION });

    if (filterDto.estado) {
      query.andWhere("caso.estado = :estado", { estado: filterDto.estado });
    }
    if (filterDto.prioridad) {
      query.andWhere("caso.prioridad = :prioridad", {
        prioridad: filterDto.prioridad,
      });
    }
    const abogadoId = alcance ?? filterDto.abogadoId;
    if (abogadoId) {
      query.andWhere("caso.abogadoId = :abogadoId", { abogadoId });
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

  /** Un caso ajeno responde 404 para no revelar que existe. */
  async findOne(id: string, alcance: Alcance): Promise<Caso> {
    const caso = await this.casoRepository.findOne({
      where: alcance
        ? { id, abogadoId: alcance, estado: SIN_ADMISIONES }
        : { id, estado: SIN_ADMISIONES },
      relations: [
        "cliente",
        "abogado",
        "areaDerecho",
        "tipoCaso",
        "actuaciones",
      ],
      order: { actuaciones: { createdAt: "DESC" } },
    });
    if (!caso) throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    // Solo los campos de resumen: el texto extraído y la ruta nunca se leen aquí.
    caso.documentos = await this.casoRepository.manager.find(CasoDocumento, {
      where: { casoId: caso.id },
      select: [...COLUMNAS_RESUMEN],
      order: { createdAt: "DESC" },
    });
    const estados = await cargarResumenAnonimizacion(
      this.casoRepository.manager,
      caso.documentos.map((d) => d.id),
    );
    for (const doc of caso.documentos) {
      const resumen = estados.get(doc.id);
      doc.estadoAnonimizacion = resumen?.estado ?? "sin_anonimizar";
      doc.anonimizacion = { automatica: resumen?.automatica ?? false, error: resumen?.error ?? null };
    }
    return caso;
  }

  async update(
    id: string,
    dto: UpdateCasoDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<Caso> {
    const caso = await this.findOne(id, alcance);
    if (alcance && dto.abogadoId && dto.abogadoId !== alcance) {
      throw new BadRequestException(
        "Solo el administrador puede cambiar el abogado del caso",
      );
    }
    const clienteId = dto.clienteId ?? caso.clienteId;
    const abogadoId = dto.abogadoId ?? caso.abogadoId;
    const cambiaResponsables =
      clienteId !== caso.clienteId || abogadoId !== caso.abogadoId;
    if (cambiaResponsables) {
      const cliente = await this.buscarCliente(clienteId, alcance);
      asegurarMismoResponsable(cliente, abogadoId);
    }
    if (dto.abogadoId && dto.abogadoId !== caso.abogadoId) {
      await asegurarAbogadoActivo(this.abogadoRepository, dto.abogadoId);
    }
    if (dto.estado) {
      await this.validarReapertura(caso, dto.estado, abogadoId);
    }
    // update() y no save(): con las relaciones cargadas, save() ignora el cambio de ids
    const cambios = soloDefinidos(dto);
    if (Object.keys(cambios).length > 0) {
      await this.casoRepository.update(id, cambios);
    }
    if (cambiaResponsables) {
      await asignarSiSinResponsable(
        this.clienteRepository,
        clienteId,
        abogadoId,
      );
    }

    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId: id,
        tipo: "nota",
        titulo: "Expediente actualizado",
        descripcion: "Se modificaron los datos generales del caso.",
        usuarioId: usuarioId ?? null,
      }),
    );

    return this.findOne(id, alcance);
  }

  async updateEstado(
    id: string,
    dto: UpdateEstadoCasoDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<Caso> {
    const caso = await this.findOne(id, alcance);
    const estadoAnterior = caso.estado;
    await this.validarReapertura(caso, dto.estado, caso.abogadoId);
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

    return this.findOne(id, alcance);
  }

  async addActuacion(
    id: string,
    dto: CreateActuacionDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<CasoActuacion> {
    await this.findOne(id, alcance);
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
    const caso = await this.findOne(id, undefined);
    await this.casoRepository.remove(caso);
    await borrarArchivosDeCasos([id]);
    return { message: "Caso eliminado exitosamente" };
  }

  /** Solo el abogado responsable del cliente puede tener abierto un caso suyo. */
  private async validarReapertura(
    caso: Caso,
    estado: string,
    abogadoId: string,
  ): Promise<void> {
    const reabre =
      CASOS_CERRADOS.includes(caso.estado) && !CASOS_CERRADOS.includes(estado);
    if (!reabre) return;
    asegurarMismoResponsable(caso.cliente, abogadoId);
    await asignarSiSinResponsable(
      this.clienteRepository,
      caso.clienteId,
      abogadoId,
    );
  }

  private async buscarCliente(id: string, alcance: Alcance): Promise<Cliente> {
    const cliente = await this.clienteRepository.findOne({
      where: alcance ? { id, abogadoId: alcance } : { id },
    });
    if (!cliente) throw new NotFoundException("Cliente no encontrado");
    return cliente;
  }

  /** La cita que origina un caso debe ser del mismo cliente y del mismo abogado. */
  private async asegurarCitaOrigen(
    id: string,
    clienteId: string,
    abogadoId: string,
  ): Promise<void> {
    const cita = await this.citaRepository.findOne({
      where: { id, clienteId, abogadoId },
    });
    if (!cita) throw new NotFoundException("Cita no encontrada");
  }
}
