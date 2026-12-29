import { Injectable } from "@nestjs/common";
import { InjectDataSource } from "@nestjs/typeorm";
import { DataSource, EntityManager } from "typeorm";
import { RecuentoDatos } from "./mi-cuenta.types";

export type AccionCuenta = "exportar_datos" | "borrar_datos";

/** Rastro de lo que una cuenta hizo con sus datos: quién, qué y cuántos. Sin nombres ni contenido. */
@Injectable()
export class EventosCuentaService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async registrar(usuarioId: string, accion: AccionCuenta, recuento: RecuentoDatos, em: EntityManager = this.dataSource.manager): Promise<void> {
    await em.query("INSERT INTO eventos_cuenta (usuario_id, accion, recuento) VALUES ($1, $2, $3::jsonb)", [usuarioId, accion, JSON.stringify(recuento)]);
  }

  async ultimaExportacion(usuarioId: string): Promise<string | null> {
    const [fila]: { fecha: Date | null }[] = await this.dataSource.query(
      "SELECT max(fecha) AS fecha FROM eventos_cuenta WHERE usuario_id = $1 AND accion = 'exportar_datos'",
      [usuarioId],
    );
    return fila.fecha?.toISOString() ?? null;
  }
}
