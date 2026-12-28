import { Controller, Get, Query, UseInterceptors } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { alcanceDe } from "../../common/utils/alcance";
import { parseIntOr, parseOptionalInt } from "../../common/utils/parse-int";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { DesempenoService } from "./desempeno.service";
import { MiDesempeno } from "./desempeno.types";
import { PlataformaService, ResumenPlataforma } from "./plataforma.service";
import { ReportesService } from "./reportes.service";
import {
  AreaSolicitada,
  EstadisticasMes,
} from "./reportes.types";

@Controller("reportes")
@Roles("abogado")
export class ReportesController {
  constructor(
    private readonly reportesService: ReportesService,
    private readonly desempenoService: DesempenoService,
    private readonly plataformaService: PlataformaService,
  ) {}

  /** Analíticas del administrador: cuentas, uso y consumo de IA. Solo cifras; nunca datos de expedientes. */
  @Get("plataforma")
  @Roles("admin")
  @UseInterceptors(NoStoreInterceptor)
  getPlataforma(@Query("meses") meses?: string): Promise<ResumenPlataforma> {
    return this.plataformaService.resumen(meses);
  }

  /** Analíticas del abogado autenticado. */
  @Get("mi-desempeno")
  @UseInterceptors(NoStoreInterceptor)
  getMiDesempeno(
    @CurrentUser() user: AuthUser,
    @Query("meses") meses?: string,
  ): Promise<MiDesempeno> {
    return this.desempenoService.getMiDesempeno(alcanceDe(user), meses);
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
