import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseInterceptors,
} from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { alcanceDe } from "../../common/utils/alcance";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { CasosService } from "./casos.service";
import { ControlProcesal } from "./control-procesal";
import {
  AvanzarEtapaDto,
  CreateActuacionDto,
  CreateCasoDto,
  FilterCasosDto,
  UpdateCasoDto,
  UpdateEstadoCasoDto,
} from "./dto/caso.dto";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";

@Controller("casos")
@Roles("admin", "abogado")
export class CasosController {
  constructor(private readonly casosService: CasosService) {}

  @Post()
  create(
    @Body() dto: CreateCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.create(dto, alcanceDe(user), user.id);
  }

  @Get()
  findAll(
    @Query() filterDto: FilterCasosDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso[]> {
    return this.casosService.findAll(filterDto, alcanceDe(user));
  }

  @Get(":id")
  @UseInterceptors(NoStoreInterceptor)
  findOne(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.findOne(id, alcanceDe(user));
  }

  @Put(":id")
  update(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.update(id, dto, alcanceDe(user), user.id);
  }

  @Patch(":id/estado")
  updateEstado(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: UpdateEstadoCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.updateEstado(id, dto, alcanceDe(user), user.id);
  }

  @Post(":id/actuaciones")
  addActuacion(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: CreateActuacionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CasoActuacion> {
    return this.casosService.addActuacion(id, dto, alcanceDe(user), user.id);
  }

  @Get(":id/control-procesal")
  @UseInterceptors(NoStoreInterceptor)
  controlProcesal(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<ControlProcesal> {
    return this.casosService.controlProcesal(id, alcanceDe(user), user.id);
  }

  @Post(":id/etapa/avanzar")
  @UseInterceptors(NoStoreInterceptor)
  avanzarEtapa(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AvanzarEtapaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ControlProcesal> {
    return this.casosService.avanzarEtapa(id, dto, alcanceDe(user), user.id);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id", ParseUUIDPipe) id: string): Promise<{ message: string }> {
    return this.casosService.remove(id);
  }
}
