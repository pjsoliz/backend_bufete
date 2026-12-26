import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { patronContiene } from "../../common/utils/like";
import { Listado, Pagina } from "../../common/utils/paginacion";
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

export const FILTROS_ESTADO_CLIENTE = ["activos", "inactivos", "todos", "archivados"] as const;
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
   * primero. `estado`: `activos`, `inactivos`, `todos` (por defecto) o `archivados` (solo estos los incluye). El abogado
   * solo cuenta sus propios casos y citas. Con `pagina` sale solo esa parte; `total` cuenta todos los que cumplen el filtro.
   */
  async findAll(
    alcance: Alcance,
    busqueda?: string,
    estado: FiltroEstadoCliente = "todos",
    pagina: Pagina | null = null,
  ): Promise<Listado<ClienteConActividad>> {
    if (!(FILTROS_ESTADO_CLIENTE as readonly string[]).includes(estado)) {
      throw new BadRequestException("El estado debe ser: activos, inactivos, todos o archivados");
    }
    const { hoyStr, horaStr } = getFechaHoraBolivia();
    const actividad: { id: string; casosActivos: number; activo: boolean; ultimaActividad: Date | null; total: number }[] =
      await this.clienteRepository.query(
        `WITH base AS (
           SELECT c.id, c.nombre_completo,
                  (SELECT count(*)::int FROM casos k WHERE k.cliente_id = c.id AND k.estado NOT IN ('cerrado', 'archivado', 'admision')
                      AND ($1::uuid IS NULL OR k.abogado_id = $1)) AS casos_activos,
                  EXISTS (SELECT 1 FROM citas t WHERE t.cliente_id = c.id AND t.estado IN ('pendiente', 'confirmada')
                      AND (t.fecha > $2::date OR (t.fecha = $2::date AND t.hora >= $3::time))
                      AND ($1::uuid IS NULL OR t.abogado_id = $1)) AS cita_futura,
                  GREATEST(
                    c.updated_at,
                    (SELECT max(k.updated_at) FROM casos k WHERE k.cliente_id = c.id AND ($1::uuid IS NULL OR k.abogado_id = $1)),
                    (SELECT max(a.created_at) FROM caso_actuaciones a JOIN casos k ON k.id = a.caso_id
                      WHERE k.cliente_id = c.id AND ($1::uuid IS NULL OR k.abogado_id = $1)),
                    (SELECT max(t.updated_at) FROM citas t WHERE t.cliente_id = c.id AND ($1::uuid IS NULL OR t.abogado_id = $1))
                  ) AS ultima
             FROM clientes c
            WHERE ($1::uuid IS NULL OR c.abogado_id = $1)
              AND (c.archivado_en IS NOT NULL) = ($5::text = 'archivados')
              AND ($4::text IS NULL OR c.nombre_completo ILIKE $4 OR c.email ILIKE $4 OR c.telefono ILIKE $4 OR c.ci ILIKE $4)
         ), marcados AS (SELECT *, (casos_activos > 0 OR cita_futura) AS activo FROM base)
         SELECT id, casos_activos AS "casosActivos", activo, ultima AS "ultimaActividad", (count(*) OVER ())::int AS total
           FROM marcados
          WHERE $5::text IN ('todos', 'archivados') OR activo = ($5::text = 'activos')
          ORDER BY activo DESC, ultima DESC NULLS LAST, nombre_completo, id
          LIMIT $6::int OFFSET $7::int`,
        [alcance ?? null, hoyStr, horaStr, busqueda ? patronContiene(busqueda) : null, estado, pagina?.limite ?? null, pagina?.salto ?? 0],
      );
    if (actividad.length === 0) return { filas: [], total: 0 };
    const clientes = await this.clienteRepository.find({ where: { id: In(actividad.map((a) => a.id)) } });
    const porId = new Map(clientes.map((c) => [c.id, c]));
    const filas: ClienteConActividad[] = [];
    for (const a of actividad) {
      const cliente = porId.get(a.id);
      if (!cliente) continue;
      filas.push(
        Object.assign(cliente, {
          activo: a.activo,
          casosActivos: a.casosActivos,
          ultimaActividad: a.ultimaActividad ? new Date(a.ultimaActividad).toISOString() : null,
        }),
      );
    }
    return { filas, total: actividad[0].total };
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

  /** Archiva sin borrar nada. 409 si aún tiene casos abiertos (admisiones incluidas) o citas por venir. */
  async archivar(id: string, alcance: Alcance): Promise<{ message: string }> {
    await this.clienteRepository.manager.transaction(async (em) => {
      const cliente = await em.findOne(Cliente, {
        where: alcance ? { id, abogadoId: alcance } : { id },
        lock: { mode: "pessimistic_write" },
      });
      if (!cliente) throw new NotFoundException(`Cliente con ID ${id} no encontrado`);
      if (cliente.archivadoEn) return;
      const { hoyStr } = getFechaHoraBolivia();
      const [pendiente]: { casos: number; citas: number }[] = await em.query(
        `SELECT (SELECT count(*)::int FROM casos WHERE cliente_id = $1 AND estado NOT IN ('cerrado', 'archivado')) AS casos,
                (SELECT count(*)::int FROM citas WHERE cliente_id = $1 AND estado IN ('pendiente', 'confirmada') AND fecha >= $2::date) AS citas`,
        [id, hoyStr],
      );
      if (pendiente.casos > 0 || pendiente.citas > 0) {
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          codigo: "cliente_con_pendientes",
          message: `No se puede archivar: tiene ${pendiente.casos} caso(s) abierto(s) y ${pendiente.citas} cita(s) por atender`,
        });
      }
      await em.update(Cliente, { id }, { archivadoEn: new Date() });
    });
    return { message: "Cliente archivado" };
  }

  async restaurar(id: string, alcance: Alcance): Promise<{ message: string }> {
    await this.findOne(id, alcance);
    await this.clienteRepository.update({ id }, { archivadoEn: null });
    return { message: "Cliente restaurado" };
  }

  /** Borrado definitivo (`?definitivo=true`): elimina al cliente, sus citas, sus casos y sus archivos. */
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
