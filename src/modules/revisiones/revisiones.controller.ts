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
import { CrearRevisionDto, RevisionResumen, RevisionVista } from "./dto/revision.dto";
import { RevisionesService } from "./revisiones.service";

@ApiTags("revisiones")
@Controller("casos/:casoId")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class RevisionesController {
  constructor(private readonly servicio: RevisionesService) {}

  @Post("revisiones")
  @HttpCode(202)
  crear(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Body() dto: CrearRevisionDto,
    @CurrentUser() user: AuthUser,
    @Headers("x-ia-escenario") escenario?: string,
  ): Promise<RevisionVista> {
    return this.servicio.crear(casoId, dto, alcanceDe(user), user.id, escenario);
  }

  @Get("revisiones/:id")
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RevisionVista> {
    return this.servicio.obtener(casoId, id, alcanceDe(user), user.id);
  }

  @Get("borradores/:id/revisiones")
  listarDeBorrador(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RevisionResumen[]> {
    return this.servicio.listarDeBorrador(casoId, id, alcanceDe(user), user.id);
  }

  @Get("documentos/:documentoId/revisiones")
  listarDeDocumento(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<RevisionResumen[]> {
    return this.servicio.listarDeDocumento(casoId, documentoId, alcanceDe(user), user.id);
  }
}
