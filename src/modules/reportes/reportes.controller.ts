import { Controller, Get, Query } from "@nestjs/common";
import { parseIntOr, parseOptionalInt } from "../../common/utils/parse-int";
import { ReportesService } from "./reportes.service";
import {
  AbogadoSolicitado,
  AreaSolicitada,
  CasoSolicitado,
  EstadisticasMes,
} from "./reportes.types";

@Controller("reportes")
export class ReportesController {
  constructor(private readonly reportesService: ReportesService) {}

  @Get("casos-mas-solicitados")
  getCasosMasSolicitados(
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<CasoSolicitado[]> {
    return this.reportesService.getCasosMasSolicitados(
      parseOptionalInt(mes),
      parseOptionalInt(anio),
    );
  }

  @Get("abogados-mas-solicitados")
  getAbogadosMasSolicitados(
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<AbogadoSolicitado[]> {
    return this.reportesService.getAbogadosMasSolicitados(
      parseOptionalInt(mes),
      parseOptionalInt(anio),
    );
  }

  @Get("estadisticas-mes")
  getEstadisticasMes(
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<EstadisticasMes> {
    const hoy = new Date();
    return this.reportesService.getEstadisticasMes(
      parseIntOr(mes, hoy.getMonth() + 1),
      parseIntOr(anio, hoy.getFullYear()),
    );
  }

  @Get("areas-mas-solicitadas")
  getAreasMasSolicitadas(
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<AreaSolicitada[]> {
    return this.reportesService.getAreasMasSolicitadas(
      parseOptionalInt(mes),
      parseOptionalInt(anio),
    );
  }
}
