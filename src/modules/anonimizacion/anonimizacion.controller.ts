import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  UseInterceptors,
} from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import { AnonimizacionService } from "./anonimizacion.service";
import { AjustesDto, AnonimizacionDetalle } from "./dto/ajustes.dto";
import { RevisarDto } from "./dto/revisar.dto";

@Controller("casos/:casoId/documentos/:documentoId/anonimizacion")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class AnonimizacionController {
  constructor(private readonly servicio: AnonimizacionService) {}

  @Post()
  generar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AnonimizacionDetalle> {
    return this.servicio.generar(casoId, documentoId, alcanceDe(user), user.id);
  }

  @Get()
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<AnonimizacionDetalle> {
    return this.servicio.obtener(casoId, documentoId, alcanceDe(user), user.id);
  }

  @Put("ajustes")
  ajustar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @Body() dto: AjustesDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnonimizacionDetalle> {
    return this.servicio.ajustar(casoId, documentoId, dto, alcanceDe(user), user.id);
  }

  @Post("revisar")
  @HttpCode(200)
  revisar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @Body() dto: RevisarDto,
    @CurrentUser() user: AuthUser,
  ): Promise<AnonimizacionDetalle> {
    return this.servicio.revisar(casoId, documentoId, dto ?? {}, alcanceDe(user), user.id);
  }
}
