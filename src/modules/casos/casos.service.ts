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
import { leerPagina, Listado } from "../../common/utils/paginacion";
import { patronContiene } from "../../common/utils/like";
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
  AvanzarEtapaDto,
  CreateActuacionDto,
  CreateCasoDto,
  FilterCasosDto,
  UpdateCasoDto,
  UpdateEstadoCasoDto,
} from "./dto/caso.dto";
import {
  ActuacionControl,
  ControlProcesal,
  construirControlProcesal,
} from "./control-procesal";
import { ETAPAS, nombreEtapa, ordenEtapa, ordenEtapaSeguro } from "./etapas";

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

  /**
   * Guarda el caso con un código nuevo dentro de la transacción `em`; reintenta (con punto de guardado) si otra alta
   * simultánea tomó el mismo código.
   */
  private async guardarConCodigoUnico(
    em: EntityManager,
    datos: Omit<Partial<Caso>, "codigoCaso">,
  ): Promise<Caso> {
    const INTENTOS = 3;
    for (let intento = 1; ; intento++) {
      const codigoCaso = await this.generarCodigoCaso(em);
      try {
        return await em.transaction((punto) =>
          punto.save(punto.create(Caso, { ...datos, codigoCaso })),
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

    // Código, caso, responsable del cliente y actuación de apertura: todo o nada.
    const casoId = await this.casoRepository.manager.transaction(async (em) => {
      // Serializa las altas de casos: dos peticiones simultáneas no calculan el mismo código.
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [
        "codigo_caso",
      ]);
      const estado = dto.estado ?? "en_evaluacion";
      const guardado = await this.guardarConCodigoUnico(em, {
        titulo: dto.titulo.trim(),
        descripcion: dto.descripcion?.trim() ?? null,
        clienteId: dto.clienteId,
        abogadoId,
        areaDerechoId: dto.areaDerechoId ?? null,
        citaOrigenId: dto.citaOrigenId ?? null,
        estado,
        fechaCierre: CASOS_CERRADOS.includes(estado) ? hoy : null,
        etapaProcesal: dto.etapaProcesal ?? "inicio",
        nurej: dto.nurej?.trim() ?? null,
        juzgado: dto.juzgado?.trim() ?? null,
        fechaInicio: dto.fechaInicio ?? hoy,
        fechaProximoVencimiento: dto.fechaProximoVencimiento ?? null,
        creadoPorUsuarioId: usuarioId ?? null,
      });

      await asignarSiSinResponsable(
        em.getRepository(Cliente),
        dto.clienteId,
        abogadoId,
      );

      await em.save(
        em.create(CasoActuacion, {
          casoId: guardado.id,
          tipo: "creacion",
          titulo: "Apertura de expediente",
          etapa: guardado.etapaProcesal,
          descripcion: `Caso ${guardado.codigoCaso} registrado para ${cliente.nombreCompleto}.`,
          usuarioId: usuarioId ?? null,
        }),
      );
      return guardado.id;
    });

    return this.findOne(casoId, alcance);
  }

  async findAll(filterDto: FilterCasosDto, alcance: Alcance): Promise<Listado<Caso>> {
    const query = this.casoRepository
      .createQueryBuilder("caso")
      .leftJoinAndSelect("caso.cliente", "cliente")
      .leftJoinAndSelect("caso.abogado", "abogado")
      .leftJoinAndSelect("caso.areaDerecho", "areaDerecho")
      // Una admisión es un borrador de `/admisiones`: nunca aparece en los casos.
      .where("caso.estado <> :admision", { admision: ESTADO_ADMISION });

    if (filterDto.sinArchivados) query.andWhere("caso.estado <> 'archivado'");
    if (filterDto.estado) {
      query.andWhere("caso.estado = :estado", { estado: filterDto.estado });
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
        "(caso.titulo ILIKE :b OR caso.codigoCaso ILIKE :b OR caso.nurej ILIKE :b OR cliente.nombreCompleto ILIKE :b OR abogado.nombre ILIKE :b)",
        { b: patronContiene(filterDto.busqueda) },
      );
    }

    if (filterDto.orden === "vencimiento") {
      query
        .orderBy("caso.fechaProximoVencimiento", "ASC", "NULLS LAST")
        .addOrderBy("caso.createdAt", "DESC");
    } else {
      query.orderBy("caso.createdAt", "DESC");
    }
    const pagina = leerPagina(filterDto.pagina, filterDto.porPagina);
    if (!pagina) {
      const filas = await query.getMany();
      return { filas, total: filas.length };
    }
    // Todas las uniones son de muchos a uno: LIMIT/OFFSET directos no parten ningún caso.
    query.addOrderBy("caso.id", "ASC").limit(pagina.limite).offset(pagina.salto);
    const [filas, total] = await query.getManyAndCount();
    return { filas, total };
  }

  /** Un caso ajeno responde 404 para no revelar que existe. */
  async findOne(id: string, alcance: Alcance): Promise<Caso> {
    const caso = await this.casoRepository.findOne({
      where: alcance
        ? { id, abogadoId: alcance, estado: SIN_ADMISIONES }
        : { id, estado: SIN_ADMISIONES },
      relations: ["cliente", "abogado", "areaDerecho", "actuaciones"],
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
      doc.anonimizacion = {
        automatica: resumen?.automatica ?? false,
        error: resumen?.error ?? null,
      };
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
    const reabre =
      !!dto.estado &&
      CASOS_CERRADOS.includes(caso.estado) &&
      !CASOS_CERRADOS.includes(dto.estado);

    await this.casoRepository.manager.transaction(async (em) => {
      // Con el caso bloqueado, la etapa se valida contra el valor vigente y no contra una lectura vieja.
      const actual = await this.bloquearCaso(em, id, alcance);
      const avanza = this.validarAvance(actual, dto.etapaProcesal, reabre);
      // update() y no save(): con las relaciones cargadas, save() ignora el cambio de ids
      const cambios: QueryDeepPartialEntity<Caso> = { ...soloDefinidos(dto) };
      if (dto.estado)
        cambios.fechaCierre = this.fechaCierreAlCambiar(actual, dto.estado);
      if (Object.keys(cambios).length > 0) {
        await em.update(Caso, { id }, cambios);
      }
      await em.save(
        em.create(CasoActuacion, {
          casoId: id,
          tipo: "nota",
          titulo: "Expediente actualizado",
          descripcion: "Se modificaron los datos generales del caso.",
          etapa:
            avanza && dto.etapaProcesal
              ? dto.etapaProcesal
              : actual.etapaProcesal,
          usuarioId: usuarioId ?? null,
        }),
      );
      if (avanza && dto.etapaProcesal) {
        await this.registrarCambioEtapa(
          em,
          actual,
          dto.etapaProcesal,
          getFechaHoraBolivia().hoyStr,
          null,
          usuarioId,
        );
      }
    });
    if (cambiaResponsables) {
      await asignarSiSinResponsable(
        this.clienteRepository,
        clienteId,
        abogadoId,
      );
    }

    return this.findOne(id, alcance);
  }

  async updateEstado(
    id: string,
    dto: UpdateEstadoCasoDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<Caso> {
    const caso = await this.findOne(id, alcance);
    await this.validarReapertura(caso, dto.estado, caso.abogadoId);
    const reabre =
      CASOS_CERRADOS.includes(caso.estado) &&
      !CASOS_CERRADOS.includes(dto.estado);

    await this.casoRepository.manager.transaction(async (em) => {
      const actual = await this.bloquearCaso(em, id, alcance);
      const avanza = this.validarAvance(actual, dto.etapaProcesal, reabre);
      const etapaNueva =
        avanza && dto.etapaProcesal ? dto.etapaProcesal : actual.etapaProcesal;
      await em.update(
        Caso,
        { id },
        {
          estado: dto.estado,
          etapaProcesal: etapaNueva,
          fechaCierre: this.fechaCierreAlCambiar(actual, dto.estado),
        },
      );
      await em.save(
        em.create(CasoActuacion, {
          casoId: id,
          tipo: "cambio_estado",
          titulo: `Estado actualizado: ${actual.estado} → ${dto.estado}`,
          descripcion: dto.nota?.trim() || null,
          ambito: "juzgado",
          etapa: etapaNueva,
          usuarioId: usuarioId ?? null,
        }),
      );
      if (avanza && dto.etapaProcesal) {
        await this.registrarCambioEtapa(
          em,
          actual,
          dto.etapaProcesal,
          getFechaHoraBolivia().hoyStr,
          null,
          usuarioId,
        );
      }
    });

    return this.findOne(id, alcance);
  }

  /** Día de cierre tras pasar al estado `nuevo`: hoy al cerrar, el mismo si ya estaba cerrado, null al reabrir. */
  private fechaCierreAlCambiar(actual: Caso, nuevo: string): string | null {
    if (!CASOS_CERRADOS.includes(nuevo)) return null;
    return CASOS_CERRADOS.includes(actual.estado) && actual.fechaCierre
      ? actual.fechaCierre
      : getFechaHoraBolivia().hoyStr;
  }

  async addActuacion(
    id: string,
    dto: CreateActuacionDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<CasoActuacion> {
    const caso = await this.findOne(id, alcance);
    if (dto.fecha) {
      this.validarFecha(dto.fecha);
      if (dto.fecha < caso.fechaInicio) {
        throw new BadRequestException(
          `La fecha no puede ser anterior al inicio del caso (${caso.fechaInicio})`,
        );
      }
    }
    const actuacion = this.actuacionRepository.create({
      casoId: id,
      tipo: dto.tipo,
      titulo: dto.titulo.trim(),
      descripcion: dto.descripcion?.trim() ?? null,
      ambito: dto.ambito ?? "despacho",
      fecha: dto.fecha ?? null,
      etapa: caso.etapaProcesal,
      usuarioId: usuarioId ?? null,
    });
    return this.actuacionRepository.save(actuacion);
  }

  /** Lee el caso (sin admisiones y dentro del alcance) bloqueándolo hasta que acabe la transacción. */
  private async bloquearCaso(
    em: EntityManager,
    id: string,
    alcance: Alcance,
  ): Promise<Caso> {
    const caso = await em.findOne(Caso, {
      where: alcance
        ? { id, abogadoId: alcance, estado: SIN_ADMISIONES }
        : { id, estado: SIN_ADMISIONES },
      lock: { mode: "pessimistic_write" },
    });
    if (!caso) throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    return caso;
  }

  /**
   * El caso solo avanza: una etapa anterior a la actual da 400; la misma o una posterior se permite.
   * Avanzar un caso cerrado o archivado da 409, salvo que la misma petición lo reabra.
   * Devuelve si la etapa realmente avanza.
   */
  private validarAvance(
    caso: Caso,
    etapa: string | undefined,
    reabre: boolean,
  ): boolean {
    if (!etapa) return false;
    const actual = ordenEtapaSeguro(caso.etapaProcesal);
    const nueva = ordenEtapa(etapa);
    if (nueva < actual) {
      throw new BadRequestException("La etapa procesal solo puede avanzar");
    }
    if (nueva === actual) return false;
    if (CASOS_CERRADOS.includes(caso.estado) && !reabre) {
      throw new ConflictException(
        "El caso está cerrado o archivado: reábrelo antes de avanzar la etapa",
      );
    }
    return true;
  }

  private validarFecha(fecha: string): void {
    const d = new Date(`${fecha}T00:00:00Z`);
    if (Number.isNaN(d.getTime()) || !d.toISOString().startsWith(fecha)) {
      throw new BadRequestException("La fecha no es válida");
    }
    if (fecha > getFechaHoraBolivia().hoyStr) {
      throw new BadRequestException("La fecha no puede ser futura");
    }
  }

  /** Cambia la etapa del caso y deja la actuación del juzgado; siempre dentro de la transacción de `em`. */
  private async registrarCambioEtapa(
    em: EntityManager,
    caso: Pick<Caso, "id" | "etapaProcesal">,
    nueva: string,
    fecha: string,
    nota: string | null,
    usuarioId?: string,
  ): Promise<void> {
    const origen = ETAPAS[ordenEtapaSeguro(caso.etapaProcesal)].clave;
    await em.update(Caso, { id: caso.id }, { etapaProcesal: nueva });
    await em.save(
      em.create(CasoActuacion, {
        casoId: caso.id,
        tipo: "cambio_etapa",
        titulo: `Etapa: ${nombreEtapa(origen)} → ${nombreEtapa(nueva)}`,
        descripcion: nota,
        ambito: "juzgado",
        fecha,
        etapa: nueva,
        etapaAnterior: origen,
        usuarioId: usuarioId ?? null,
      }),
    );
  }

  /** Línea de tiempo del proceso: etapas con sus fechas, actuaciones y resumen. */
  async controlProcesal(
    id: string,
    alcance: Alcance,
    usuarioActualId?: string,
  ): Promise<ControlProcesal> {
    const caso = await this.casoRepository.findOne({
      where: alcance
        ? { id, abogadoId: alcance, estado: SIN_ADMISIONES }
        : { id, estado: SIN_ADMISIONES },
    });
    if (!caso) throw new NotFoundException(`Caso con ID ${id} no encontrado`);
    return this.armarControl(
      this.casoRepository.manager,
      caso,
      alcance,
      usuarioActualId,
    );
  }

  /**
   * Fecha del acto: la indicada o, si no hay, la de `created_at` en hora de Bolivia
   * (`created_at` es un TIMESTAMP sin zona guardado en UTC; la conexión fija la sesión en UTC).
   */
  private static readonly FECHA_SQL =
    "COALESCE(a.fecha, (a.created_at AT TIME ZONE 'UTC' AT TIME ZONE 'America/La_Paz')::date)";

  private async armarControl(
    em: EntityManager,
    caso: Caso,
    alcance: Alcance,
    usuarioActualId?: string,
  ): Promise<ControlProcesal> {
    const fecha = CasosService.FECHA_SQL;
    // El admin ve el nombre de todos; un abogado, solo el suyo (no el de colegas que tocaron el caso).
    const filas: ActuacionControl[] = await em.query(
      `SELECT a.id, a.tipo, a.titulo, a.descripcion, a.ambito,
              to_char(${fecha}, 'YYYY-MM-DD') AS fecha, a.etapa, a.etapa_anterior AS "etapaAnterior",
              CASE WHEN a.usuario_id IS NULL THEN NULL
                   WHEN $2::boolean OR a.usuario_id = $3::uuid THEN u.nombre_completo
                   ELSE 'Otro usuario del bufete' END AS usuario,
              a.created_at AS "createdAt"
         FROM caso_actuaciones a
         LEFT JOIN usuarios u ON u.id = a.usuario_id
        WHERE a.caso_id = $1
        ORDER BY ${fecha} ASC, a.created_at ASC`,
      [caso.id, alcance === undefined, usuarioActualId ?? null],
    );
    return construirControlProcesal(caso, filas, getFechaHoraBolivia().hoyStr);
  }

  /** Avanza el caso a una etapa posterior (se pueden saltar etapas) y deja la actuación del juzgado. */
  async avanzarEtapa(
    id: string,
    dto: AvanzarEtapaDto,
    alcance: Alcance,
    usuarioId?: string,
  ): Promise<ControlProcesal> {
    const nueva = ordenEtapa(dto.etapa);
    if (nueva < 0) throw new BadRequestException("Etapa procesal inválida");
    if (dto.fecha) this.validarFecha(dto.fecha);
    const nota = dto.nota?.trim() || null;
    const hoy = getFechaHoraBolivia().hoyStr;

    return this.casoRepository.manager.transaction(async (em) => {
      const caso = await this.bloquearCaso(em, id, alcance);
      if (CASOS_CERRADOS.includes(caso.estado)) {
        throw new ConflictException(
          "El caso está cerrado o archivado: reábrelo antes de avanzar la etapa",
        );
      }
      if (nueva <= ordenEtapaSeguro(caso.etapaProcesal)) {
        throw new BadRequestException(
          "La etapa debe ser posterior a la actual: la etapa procesal solo puede avanzar",
        );
      }
      const fecha = dto.fecha ?? hoy;
      const ultimo = await em.query(
        `SELECT to_char(MAX(${CasosService.FECHA_SQL}), 'YYYY-MM-DD') AS fecha
           FROM caso_actuaciones a WHERE a.caso_id = $1 AND a.tipo = 'cambio_etapa'`,
        [id],
      );
      const minima = [caso.fechaInicio, ultimo[0]?.fecha]
        .filter(Boolean)
        .sort()
        .pop() as string;
      if (fecha < minima) {
        throw new BadRequestException(
          `La fecha no puede ser anterior al ${minima} (inicio del caso o último cambio de etapa)`,
        );
      }
      await this.registrarCambioEtapa(
        em,
        caso,
        ETAPAS[nueva].clave,
        fecha,
        nota,
        usuarioId,
      );
      const actualizado = await em.findOneOrFail(Caso, { where: { id } });
      return this.armarControl(em, actualizado, alcance, usuarioId);
    });
  }

  /** Archiva sin borrar nada; queda como actuación del caso. */
  async archivar(id: string, usuarioId: string): Promise<{ message: string }> {
    const caso = await this.findOne(id, undefined);
    if (caso.estado !== "archivado") await this.updateEstado(id, { estado: "archivado" }, undefined, usuarioId);
    return { message: "Caso archivado" };
  }

  /** Borrado definitivo (`?definitivo=true`): elimina el caso y sus archivos. */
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
