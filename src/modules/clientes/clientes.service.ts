import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, ILike, Repository } from "typeorm";
import { patronContiene } from "../../common/utils/like";
import { Alcance } from "../../common/utils/alcance";
import { soloDefinidos } from "../../common/utils/solo-definidos";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import { Abogado } from "../../entities/abogado.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Caso } from "../../entities/caso.entity";
import { borrarArchivosDeCasos } from "../../common/utils/almacenamiento-documentos";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { esFechaReal } from "../citas/citas.service";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";
import {
  asegurarSinPendientes,
  reasignarPendientes,
} from "./reasignar-pendientes";

export const FILTROS_ESTADO_CLIENTE = ["activos", "inactivos", "todos"] as const;
export type FiltroEstadoCliente = (typeof FILTROS_ESTADO_CLIENTE)[number];

/** Cliente de la lista con su actividad (para ordenar y filtrar Activos/Inactivos). */
export type ClienteConActividad = Cliente & {
  /** Casos del cliente que no están cerrados ni archivados. */
  casosActivos: number;
  /** Tiene un caso abierto o una cita pendiente o confirmada de hoy en adelante. */
  activo: boolean;
  /** Lo más reciente entre el propio cliente, sus casos, actuaciones y citas (ISO); null si no hay. */
  ultimaActividad: string | null;
};

/** La fecha de nacimiento debe existir en el calendario, no ser futura ni anterior a 1900. */
function validarFechaNacimiento(fecha: string | null | undefined): void {
  if (fecha === null || fecha === undefined) return;
  if (!esFechaReal(fecha) || fecha < "1900-01-01" || fecha > getFechaHoraBolivia().hoyStr) {
    throw new BadRequestException("La fecha de nacimiento no es válida (no puede ser futura)");
  }
}

@Injectable()
export class ClientesService {
  constructor(
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  async create(dto: CreateClienteDto, alcance: Alcance): Promise<Cliente> {
    validarFechaNacimiento(dto.fechaNacimiento);
    const abogadoId = alcance ?? dto.abogadoId ?? null;
    if (!alcance && abogadoId) {
      await this.asegurarAbogado(abogadoId);
    }
    const { forzar, ...datos } = dto;
    if (forzar !== true) {
      const candidatos = await this.buscarDuplicados(datos.ci, datos.telefono, alcance);
      if (candidatos.length > 0) {
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          codigo: "cliente_posible_duplicado",
          message: "Ya hay un cliente con la misma CI o el mismo teléfono. Confirma para crearlo igual.",
          candidatos,
        });
      }
    }
    return this.clienteRepository.save(
      this.clienteRepository.create({ ...datos, abogadoId }),
    );
  }

  /** Clientes con la misma CI o el mismo teléfono: los del abogado, o cualquiera si es el admin. */
  private async buscarDuplicados(
    ci: string | null | undefined,
    telefono: string | null | undefined,
    alcance: Alcance,
  ): Promise<{ id: string; nombreCompleto: string; ci: string | null; telefono: string | null }[]> {
    const ciLimpia = ci?.trim() || null;
    const telefonoLimpio = telefono?.trim() || null;
    if (!ciLimpia && !telefonoLimpio) return [];
    const consulta = this.clienteRepository
      .createQueryBuilder("c")
      .select(["c.id", "c.nombreCompleto", "c.ci", "c.telefono"])
      .where(
        "((:ci::text IS NOT NULL AND lower(c.ci) = lower(:ci)) OR (:telefono::text IS NOT NULL AND c.telefono = :telefono))",
        { ci: ciLimpia, telefono: telefonoLimpio },
      );
    if (alcance) consulta.andWhere("c.abogadoId = :alcance", { alcance });
    const filas = await consulta.orderBy("c.nombreCompleto", "ASC").limit(10).getMany();
    return filas.map((c) => ({ id: c.id, nombreCompleto: c.nombreCompleto, ci: c.ci, telefono: c.telefono }));
  }

  /**
   * Lista de clientes con `casosActivos` y `ultimaActividad`. Activo = tiene un caso no cerrado ni archivado o una cita
   * pendiente o confirmada de hoy en adelante. Orden: activos primero y, dentro de cada grupo, la actividad más reciente
   * primero. `estado`: `activos`, `inactivos` o `todos` (por defecto). El abogado solo cuenta sus propios casos y citas.
   */
  async findAll(alcance: Alcance, busqueda?: string, estado: FiltroEstadoCliente = "todos"): Promise<ClienteConActividad[]> {
    if (!(FILTROS_ESTADO_CLIENTE as readonly string[]).includes(estado)) {
      throw new BadRequestException("El estado debe ser: activos, inactivos o todos");
    }
    const clientes = await this.buscar(alcance, busqueda);
    if (clientes.length === 0) return [];
    const { hoyStr, horaStr } = getFechaHoraBolivia();
    const filas: { id: string; casosActivos: number; citaFutura: boolean; ultimaActividad: Date | null }[] =
      await this.clienteRepository.query(
        `SELECT c.id,
                (SELECT count(*)::int FROM casos k WHERE k.cliente_id = c.id AND k.estado NOT IN ('cerrado', 'archivado', 'admision')
                    AND ($2::uuid IS NULL OR k.abogado_id = $2)) AS "casosActivos",
                EXISTS (SELECT 1 FROM citas t WHERE t.cliente_id = c.id AND t.estado IN ('pendiente', 'confirmada')
                    AND (t.fecha > $3::date OR (t.fecha = $3::date AND t.hora >= $4::time))
                    AND ($2::uuid IS NULL OR t.abogado_id = $2)) AS "citaFutura",
                GREATEST(
                  c.updated_at,
                  (SELECT max(k.updated_at) FROM casos k WHERE k.cliente_id = c.id AND ($2::uuid IS NULL OR k.abogado_id = $2)),
                  (SELECT max(a.created_at) FROM caso_actuaciones a JOIN casos k ON k.id = a.caso_id
                    WHERE k.cliente_id = c.id AND ($2::uuid IS NULL OR k.abogado_id = $2)),
                  (SELECT max(t.updated_at) FROM citas t WHERE t.cliente_id = c.id AND ($2::uuid IS NULL OR t.abogado_id = $2))
                ) AS "ultimaActividad"
           FROM clientes c WHERE c.id = ANY($1::uuid[])`,
        [clientes.map((c) => c.id), alcance ?? null, hoyStr, horaStr],
      );
    const actividad = new Map(filas.map((f) => [f.id, f]));
    const lista = clientes.map((c) => {
      const a = actividad.get(c.id);
      const casosActivos = a?.casosActivos ?? 0;
      return {
        activo: casosActivos > 0 || a?.citaFutura === true,
        cliente: Object.assign(c, {
          activo: casosActivos > 0 || a?.citaFutura === true,
          casosActivos,
          ultimaActividad: a?.ultimaActividad ? new Date(a.ultimaActividad).toISOString() : null,
        }) as ClienteConActividad,
      };
    });
    return lista
      .filter((x) => estado === "todos" || (estado === "activos") === x.activo)
      .sort(
        (x, y) =>
          Number(y.activo) - Number(x.activo) ||
          (y.cliente.ultimaActividad ?? "").localeCompare(x.cliente.ultimaActividad ?? "") ||
          x.cliente.nombreCompleto.localeCompare(y.cliente.nombreCompleto, "es"),
      )
      .map((x) => x.cliente);
  }

  private buscar(alcance: Alcance, busqueda?: string): Promise<Cliente[]> {
    const base: FindOptionsWhere<Cliente> = alcance
      ? { abogadoId: alcance }
      : {};
    const patron = busqueda ? ILike(patronContiene(busqueda)) : undefined;
    const where: FindOptionsWhere<Cliente> | FindOptionsWhere<Cliente>[] =
      patron
        ? [
            { ...base, nombreCompleto: patron },
            { ...base, email: patron },
            { ...base, telefono: patron },
            { ...base, ci: patron },
          ]
        : base;
    return this.clienteRepository.find({
      where,
      order: { nombreCompleto: "ASC" },
    });
  }

  /** Un cliente ajeno responde 404 para no revelar que existe. */
  async findOne(id: string, alcance: Alcance): Promise<Cliente> {
    // `notas` es `select: false` (no sale cuando el cliente viaja dentro de otra respuesta): aquí se pide a propósito.
    const consulta = this.clienteRepository
      .createQueryBuilder("c")
      .addSelect("c.notas")
      .leftJoinAndSelect("c.citas", "cita")
      .where("c.id = :id", { id });
    if (alcance) consulta.andWhere("c.abogadoId = :alcance", { alcance });
    const cliente = await consulta.getOne();
    if (!cliente) {
      throw new NotFoundException(`Cliente con ID ${id} no encontrado`);
    }
    if (alcance) {
      cliente.citas = cliente.citas.filter((c) => c.abogadoId === alcance);
    }
    return cliente;
  }

  async update(
    id: string,
    dto: UpdateClienteDto,
    alcance: Alcance,
  ): Promise<Cliente> {
    validarFechaNacimiento(dto.fechaNacimiento);
    const actual = await this.findOne(id, alcance);
    let nuevoAbogadoId: string | null = null;
    if (dto.abogadoId !== undefined) {
      if (alcance && dto.abogadoId !== alcance) {
        throw new BadRequestException(
          "Solo el administrador puede reasignar un cliente",
        );
      }
      if (dto.abogadoId && dto.abogadoId !== actual.abogadoId) {
        await asegurarAbogadoActivo(this.abogadoRepository, dto.abogadoId);
        nuevoAbogadoId = dto.abogadoId;
      }
    }
    const quitaResponsable = dto.abogadoId === null && !!actual.abogadoId;
    const cambios = soloDefinidos(dto);
    if (Object.keys(cambios).length > 0) {
      await this.clienteRepository.manager.transaction(async (manager) => {
        if (quitaResponsable) {
          await asegurarSinPendientes(manager, id);
        }
        await manager.update(Cliente, id, cambios);
        if (nuevoAbogadoId) {
          await reasignarPendientes(manager, id, nuevoAbogadoId);
        }
      });
    }
    return this.findOne(id, alcance);
  }

  async remove(id: string): Promise<{ message: string }> {
    const cliente = await this.findOne(id, undefined);
    const casos = await this.clienteRepository.manager.find(Caso, {
      where: { clienteId: id },
      select: { id: true },
    });
    await this.clienteRepository.remove(cliente);
    await borrarArchivosDeCasos(casos.map((caso) => caso.id));
    return { message: "Cliente eliminado exitosamente" };
  }

  private async asegurarAbogado(id: string): Promise<void> {
    const abogado = await this.abogadoRepository.findOne({ where: { id } });
    if (!abogado) {
      throw new NotFoundException("Abogado no encontrado");
    }
  }
}
