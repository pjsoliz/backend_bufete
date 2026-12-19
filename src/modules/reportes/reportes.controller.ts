import { Controller, Get, Query, UseInterceptors } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { alcanceDe } from "../../common/utils/alcance";
import { parseIntOr, parseOptionalInt } from "../../common/utils/parse-int";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { DesempenoService } from "./desempeno.service";
import { MiDesempeno } from "./desempeno.types";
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
  constructor(
    private readonly reportesService: ReportesService,
    private readonly desempenoService: DesempenoService,
  ) {}

  /** Métricas de desempeño de un abogado. El abogado ve las suyas; el admin indica `abogadoId`. */
  @Get("mi-desempeno")
  @UseInterceptors(NoStoreInterceptor)
  getMiDesempeno(
    @CurrentUser() user: AuthUser,
    @Query("abogadoId") abogadoId?: string,
    @Query("meses") meses?: string,
  ): Promise<MiDesempeno> {
    return this.desempenoService.getMiDesempeno(alcanceDe(user), abogadoId, meses);
  }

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
