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
import { CrearTareaDto, TareaIaVista } from "./dto/crear-tarea.dto";
import { IaService } from "./ia.service";

@ApiTags("ia")
@Controller("casos/:casoId/ia/tareas")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class IaController {
  constructor(private readonly servicio: IaService) {}

  @Post()
  @HttpCode(202)
  crear(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Body() dto: CrearTareaDto,
    @CurrentUser() user: AuthUser,
    @Headers("x-ia-escenario") escenario?: string,
  ): Promise<TareaIaVista> {
    return this.servicio.crear(casoId, dto, alcanceDe(user), user.id, escenario);
  }

  @Get()
  listar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<TareaIaVista[]> {
    return this.servicio.listar(casoId, alcanceDe(user), user.id);
  }

  @Get(":id")
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<TareaIaVista> {
    return this.servicio.obtener(casoId, id, alcanceDe(user), user.id);
  }
}
