import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { ObjectLiteral, Repository, SelectQueryBuilder } from "typeorm";
import { Cita } from "../../entities/cita.entity";
import {
  AbogadoSolicitado,
  AreaSolicitada,
  CasoSolicitado,
  ConteoPorEstado,
  ConteoPorOrigen,
  ConteoPorUrgencia,
  EstadisticasMes,
} from "./reportes.types";

@Injectable()
export class ReportesService {
  constructor(
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
  ) {}

  getCasosMasSolicitados(
    mes?: number,
    anio?: number,
  ): Promise<CasoSolicitado[]> {
    return this.topPorRelacion<CasoSolicitado>(
      "tipoCaso",
      "tc",
      "tipoCaso",
      mes,
      anio,
    );
  }

  getAbogadosMasSolicitados(
    mes?: number,
    anio?: number,
  ): Promise<AbogadoSolicitado[]> {
    return this.topPorRelacion<AbogadoSolicitado>(
      "abogado",
      "a",
      "abogado",
      mes,
      anio,
    );
  }

  getAreasMasSolicitadas(
    mes?: number,
    anio?: number,
  ): Promise<AreaSolicitada[]> {
    return this.topPorRelacion<AreaSolicitada>(
      "areaDerecho",
      "ad",
      "areaDerecho",
      mes,
      anio,
    );
  }

  async getEstadisticasMes(
    mes: number,
    anio: number,
  ): Promise<EstadisticasMes> {
    const [totalCitas, citasPorEstado, citasPorOrigen, citasPorUrgencia] =
      await Promise.all([
        this.filtrarPorMes(
          this.citaRepository.createQueryBuilder("cita"),
          mes,
          anio,
        ).getCount(),
        this.contarPor<ConteoPorEstado>("estado", mes, anio),
        this.contarPor<ConteoPorOrigen>("origen", mes, anio),
        this.contarPor<ConteoPorUrgencia>("urgencia", mes, anio),
      ]);

    return {
      mes,
      anio,
      totalCitas,
      citasPorEstado,
      citasPorOrigen,
      citasPorUrgencia,
    };
  }

  /** Top 10 de citas agrupadas por el nombre de una relación (tipo de caso, abogado o área). */
  private topPorRelacion<T>(
    relacion: "tipoCaso" | "abogado" | "areaDerecho",
    alias: string,
    etiqueta: string,
    mes?: number,
    anio?: number,
  ): Promise<T[]> {
    const query = this.citaRepository
      .createQueryBuilder("cita")
      .select(`${alias}.nombre`, etiqueta)
      .addSelect("COUNT(cita.id)", "total")
      .leftJoin(`cita.${relacion}`, alias)
      .groupBy(`${alias}.nombre`)
      .orderBy("total", "DESC")
      .limit(10);

    return this.filtrarPorMes(query, mes, anio).getRawMany<T>();
  }

  /** Cuenta las citas de un mes agrupadas por un campo de la propia cita. */
  private contarPor<T>(
    campo: "estado" | "origen" | "urgencia",
    mes: number,
    anio: number,
  ): Promise<T[]> {
    return this.filtrarPorMes(
      this.citaRepository.createQueryBuilder("cita"),
      mes,
      anio,
    )
      .select(`cita.${campo}`, campo)
      .addSelect("COUNT(cita.id)", "total")
      .groupBy(`cita.${campo}`)
      .getRawMany<T>();
  }

  private filtrarPorMes<T extends ObjectLiteral>(
    query: SelectQueryBuilder<T>,
    mes?: number,
    anio?: number,
  ): SelectQueryBuilder<T> {
    if (mes && anio) {
      query.andWhere("EXTRACT(MONTH FROM cita.fecha) = :mes", { mes });
      query.andWhere("EXTRACT(YEAR FROM cita.fecha) = :anio", { anio });
    }
    return query;
  }
}
