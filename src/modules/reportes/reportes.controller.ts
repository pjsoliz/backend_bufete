import { Controller, Get, Query } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { alcanceDe } from "../../common/utils/alcance";
import { parseIntOr, parseOptionalInt } from "../../common/utils/parse-int";
import { ReportesService } from "./reportes.service";
import {
  AbogadoSolicitado,
  AreaSolicitada,
  CasoSolicitado,
  EstadisticasMes,
} from "./reportes.types";

@Controller("reportes")
@Roles("admin", "abogado")
export class ReportesController {
  constructor(private readonly reportesService: ReportesService) {}

  @Get("casos-mas-solicitados")
  getCasosMasSolicitados(
    @CurrentUser() user: AuthUser,
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<CasoSolicitado[]> {
    return this.reportesService.getCasosMasSolicitados(
      alcanceDe(user),
      parseOptionalInt(mes),
      parseOptionalInt(anio),
    );
  }

  @Get("abogados-mas-solicitados")
  @Roles("admin")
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
    @CurrentUser() user: AuthUser,
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<EstadisticasMes> {
    const hoy = new Date();
    return this.reportesService.getEstadisticasMes(
      alcanceDe(user),
      parseIntOr(mes, hoy.getMonth() + 1),
      parseIntOr(anio, hoy.getFullYear()),
    );
  }

  @Get("areas-mas-solicitadas")
  getAreasMasSolicitadas(
    @CurrentUser() user: AuthUser,
    @Query("mes") mes?: string,
    @Query("anio") anio?: string,
  ): Promise<AreaSolicitada[]> {
    return this.reportesService.getAreasMasSolicitadas(
      alcanceDe(user),
      parseOptionalInt(mes),
      parseOptionalInt(anio),
    );
  }
}
