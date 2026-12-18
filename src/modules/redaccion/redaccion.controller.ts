import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import {
  CrearFlujoDto,
  FlujoDetalleVista,
  FlujoVista,
  InstruccionesPrevisualizadas,
  PrevisualizarInstruccionesDto,
} from "./dto/redaccion.dto";
import { RedaccionService } from "./redaccion.service";

@ApiTags("redaccion")
@Controller("casos/:casoId/redaccion")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class RedaccionController {
  constructor(private readonly servicio: RedaccionService) {}

  @Post()
  @HttpCode(202)
  crear(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Body() dto: CrearFlujoDto,
    @CurrentUser() user: AuthUser,
    @Headers("x-ia-escenario") escenario?: string,
  ): Promise<FlujoVista> {
    return this.servicio.crear(casoId, dto, alcanceDe(user), user.id, escenario);
  }

  @Post("instrucciones/previsualizar")
  @HttpCode(200)
  previsualizar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Body() dto: PrevisualizarInstruccionesDto,
    @CurrentUser() user: AuthUser,
  ): Promise<InstruccionesPrevisualizadas> {
    return this.servicio.previsualizarInstrucciones(casoId, dto, alcanceDe(user));
  }

  @Get()
  listar(@Param("casoId", ParseUUIDPipe) casoId: string, @CurrentUser() user: AuthUser): Promise<FlujoVista[]> {
    return this.servicio.listar(casoId, alcanceDe(user));
  }

  @Get(":flujoId")
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("flujoId", ParseUUIDPipe) flujoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<FlujoDetalleVista> {
    return this.servicio.obtener(casoId, flujoId, alcanceDe(user));
  }
}
