import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import { AgenteService } from "./agente.service";
import {
  ActualizarConversacionDto,
  ConversacionResumen,
  ConversacionVista,
  CrearConversacionDto,
  EnviarMensajeDto,
  EnvioMensajeVista,
  EspecialidadVista,
  ListarConversacionesQueryDto,
  MensajeVista,
  RequisitosQueryDto,
  VincularDto,
} from "./dto/agente.dto";
import { ResultadoRequisitos } from "./requisitos-escrito";

@ApiTags("agente")
@Controller("agente")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class AgenteController {
  constructor(private readonly servicio: AgenteService) {}

  @Get("especialidades")
  especialidades(): Promise<EspecialidadVista[]> {
    return this.servicio.especialidades();
  }

  @Post("conversaciones")
  crear(@Body() dto: CrearConversacionDto, @CurrentUser() user: AuthUser): Promise<ConversacionVista> {
    return this.servicio.crear(dto, alcanceDe(user), user.id);
  }

  @Get("conversaciones")
  listar(@Query() query: ListarConversacionesQueryDto, @CurrentUser() user: AuthUser): Promise<ConversacionResumen[]> {
    return this.servicio.listar(query.casoId, alcanceDe(user));
  }

  @Get("conversaciones/:id")
  obtener(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<ConversacionVista> {
    return this.servicio.obtener(id, alcanceDe(user), user.id);
  }

  @Patch("conversaciones/:id")
  actualizar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ActualizarConversacionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConversacionVista> {
    return this.servicio.actualizar(id, dto, alcanceDe(user));
  }

  @Delete("conversaciones/:id")
  eliminar(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<{ message: string }> {
    return this.servicio.eliminar(id, alcanceDe(user), user.id);
  }

  @Post("conversaciones/:id/mensajes")
  @HttpCode(202)
  enviar(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EnviarMensajeDto,
    @CurrentUser() user: AuthUser,
    @Headers("x-ia-escenario") escenario?: string,
  ): Promise<EnvioMensajeVista> {
    return this.servicio.enviarMensaje(id, dto, alcanceDe(user), user.id, escenario);
  }

  @Get("conversaciones/:id/mensajes/:mensajeId")
  mensaje(
    @Param("id", ParseUUIDPipe) id: string,
    @Param("mensajeId", ParseUUIDPipe) mensajeId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<MensajeVista> {
    return this.servicio.obtenerMensaje(id, mensajeId, alcanceDe(user));
  }

  @Post("conversaciones/:id/vinculos")
  vincular(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: VincularDto,
    @CurrentUser() user: AuthUser,
  ): Promise<MensajeVista> {
    return this.servicio.vincular(id, dto, alcanceDe(user), user.id);
  }

  @Get("casos/:casoId/requisitos")
  requisitos(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Query() query: RequisitosQueryDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ResultadoRequisitos> {
    return this.servicio.requisitos(casoId, query.tipoEscrito, alcanceDe(user));
  }
}
