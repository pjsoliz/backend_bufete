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
  Res,
  UseInterceptors,
} from "@nestjs/common";
import { Response } from "express";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { alcanceDe } from "../../common/utils/alcance";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { CABECERA_TOTAL } from "../../common/utils/paginacion";
import { CasosService } from "./casos.service";
import { ConsentimientoService, ConsentimientoVista } from "./consentimiento.service";
import { ControlProcesal } from "./control-procesal";
import {
  AvanzarEtapaDto,
  ConsentimientoIaDto,
  CreateActuacionDto,
  CreateCasoDto,
  FilterCasosDto,
  UpdateCasoDto,
  UpdateEstadoCasoDto,
} from "./dto/caso.dto";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";

@Controller("casos")
@Roles("abogado")
export class CasosController {
  constructor(
    private readonly casosService: CasosService,
    private readonly consentimiento: ConsentimientoService,
  ) {}

  @Post()
  create(
    @Body() dto: CreateCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.create(dto, alcanceDe(user), user.id);
  }

  @Get()
  async findAll(
    @Query() filterDto: FilterCasosDto,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
  ): Promise<Caso[]> {
    const { filas, total } = await this.casosService.findAll(filterDto, alcanceDe(user));
    res.setHeader(CABECERA_TOTAL, total);
    return filas;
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

  /** Registra o retira la autorización del cliente para usar IA. Vale también para una admisión en curso. */
  @Put(":id/consentimiento-ia")
  consentimientoIa(
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: ConsentimientoIaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<ConsentimientoVista> {
    return this.consentimiento.registrar(id, dto.otorgado, alcanceDe(user), user.id);
  }

  /** Archiva el caso (no borra nada). Solo con `?definitivo=true` se eliminan el caso y sus archivos. */
  @Delete(":id")
  remove(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Query("definitivo") definitivo?: string,
  ): Promise<{ message: string }> {
    return definitivo === "true" ? this.casosService.remove(id, alcanceDe(user)) : this.casosService.archivar(id, alcanceDe(user), user.id);
  }
}
