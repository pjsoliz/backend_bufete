import { BadRequestException, ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource } from "typeorm";
import { esViolacionUnica } from "../../common/utils/violacion-unica";
import { ActualizarPlanDto, CrearPlanDto } from "./dto/suscripcion.dto";
import { PlanConUso } from "./suscripciones.types";

const VISTA = `SELECT p.id, p.nombre, p.precio_mensual::float8 AS "precioMensual", p.tokens_mes AS "tokensMes", p.activo,
                      (SELECT count(*)::int FROM suscripciones s WHERE s.plan_id = p.id) AS cuentas
                 FROM planes p`;

@Injectable()
export class PlanesService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  listar(): Promise<PlanConUso[]> {
    return this.dataSource.query(`${VISTA} ORDER BY p.activo DESC, p.precio_mensual, p.nombre`);
  }

  async crear(dto: CrearPlanDto): Promise<PlanConUso> {
    const filas = await this.conNombreUnico<{ id: string }[]>(
      "INSERT INTO planes (nombre, precio_mensual, tokens_mes) VALUES ($1, $2, $3) RETURNING id",
      [this.limpio(dto.nombre), dto.precioMensual, dto.tokensMes],
    );
    return this.obtener(filas[0].id);
  }

  async actualizar(id: string, dto: ActualizarPlanDto): Promise<PlanConUso> {
    const actual = await this.obtener(id);
    if (dto.activo === false && actual.activo) await this.asegurarOtroActivo(id);
    await this.conNombreUnico(
      `UPDATE planes SET nombre = COALESCE($2, nombre), precio_mensual = COALESCE($3, precio_mensual),
              tokens_mes = COALESCE($4, tokens_mes), activo = COALESCE($5, activo), updated_at = CURRENT_TIMESTAMP
        WHERE id = $1`,
      [id, dto.nombre === undefined ? null : this.limpio(dto.nombre), dto.precioMensual ?? null, dto.tokensMes ?? null, dto.activo ?? null],
    );
    return this.obtener(id);
  }

  private async obtener(id: string): Promise<PlanConUso> {
    const filas: PlanConUso[] = await this.dataSource.query(`${VISTA} WHERE p.id = $1`, [id]);
    if (!filas[0]) throw new NotFoundException("El plan no existe");
    return filas[0];
  }

  /** Las cuentas nuevas empiezan con el plan activo más barato: siempre tiene que quedar uno. */
  private async asegurarOtroActivo(id: string): Promise<void> {
    const filas: unknown[] = await this.dataSource.query("SELECT 1 FROM planes WHERE activo AND id <> $1 LIMIT 1", [id]);
    if (filas.length === 0) throw new ConflictException("Tiene que quedar al menos un plan activo");
  }

  private limpio(nombre: string): string {
    const limpio = nombre.trim();
    if (limpio.length < 2) throw new BadRequestException("El nombre debe tener al menos 2 caracteres");
    return limpio;
  }

  private async conNombreUnico<T>(sql: string, parametros: unknown[]): Promise<T> {
    try {
      return await this.dataSource.query(sql, parametros);
    } catch (error) {
      if (esViolacionUnica(error)) throw new ConflictException("Ya existe un plan con ese nombre");
      throw error;
    }
  }
}
