import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { AdmisionesService } from "./admisiones.service";
import {
  AdmisionCreada,
  AdmisionDetalle,
  AdmisionListada,
  ConfirmarAdmisionDto,
  ConfirmarPasosDto,
  ConfirmarPasosRespuesta,
  ConfirmarTodoDto,
  ConfirmarTodoRespuesta,
  CrearAdmisionDto,
  PropuestaAdmision,
  PropuestaQueryDto,
} from "./dto/admision.dto";

@ApiTags("admisiones")
@Controller("admisiones")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class AdmisionesController {
  constructor(private readonly servicio: AdmisionesService) {}

  @Post()
  crear(@Body() dto: CrearAdmisionDto, @CurrentUser() user: AuthUser): Promise<AdmisionCreada> {
    return this.servicio.crear(dto, alcanceDe(user), user.id);
  }

  @Get()
  listar(@CurrentUser() user: AuthUser): Promise<AdmisionListada[]> {
    return this.servicio.listar(alcanceDe(user));
  }

  @Get(":id")
  detalle(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<AdmisionDetalle> {
    return this.servicio.detalle(id, alcanceDe(user));
  }

  @Get(":id/propuesta")
  propuesta(
    @Param("id", ParseUUIDPipe) id: string,
    @Query() query: PropuestaQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<PropuestaAdmision> {
    return this.servicio.propuesta(id, query.parte, alcanceDe(user), user.id);
  }

  @Post(":id/confirmar")
  confirmar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmarAdmisionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.servicio.confirmar(id, dto, alcanceDe(user), user.id);
  }

  @Post(":id/confirmar-todo")
  confirmarTodo(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmarTodoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConfirmarTodoRespuesta> {
    return this.servicio.confirmarTodo(id, dto, alcanceDe(user), user.id);
  }

  @Post(":id/confirmar-pasos")
  confirmarPasos(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConfirmarPasosDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConfirmarPasosRespuesta> {
    return this.servicio.confirmarPasos(id, dto, alcanceDe(user), user.id);
  }

  @Delete(":id")
  descartar(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<{ message: string }> {
    return this.servicio.descartar(id, alcanceDe(user));
  }
}
