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
import { AnalisisService } from "./analisis.service";
import { AnalisisResumen, AnalisisVista, CrearAnalisisDto } from "./dto/analisis.dto";

@ApiTags("analisis")
@Controller("casos/:casoId")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class AnalisisController {
  constructor(private readonly servicio: AnalisisService) {}

  @Post("documentos/:documentoId/analisis")
  @HttpCode(202)
  crear(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @Body() dto: CrearAnalisisDto,
    @CurrentUser() user: AuthUser,
    @Headers("x-ia-escenario") escenario?: string,
  ): Promise<AnalisisVista> {
    return this.servicio.crear(casoId, documentoId, dto, alcanceDe(user), user.id, escenario);
  }

  @Get("documentos/:documentoId/analisis")
  listar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalisisResumen[]> {
    return this.servicio.listar(casoId, documentoId, alcanceDe(user), user.id);
  }

  @Get("analisis/:analisisId")
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("analisisId", ParseUUIDPipe) analisisId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AnalisisVista> {
    return this.servicio.obtener(casoId, analisisId, alcanceDe(user), user.id);
  }
}
