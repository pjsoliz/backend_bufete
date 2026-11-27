import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { CasosService } from "./casos.service";
import {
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
    return this.casosService.create(dto, user?.id);
  }

  @Get()
  findAll(@Query() filterDto: FilterCasosDto): Promise<Caso[]> {
    return this.casosService.findAll(filterDto);
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<Caso> {
    return this.casosService.findOne(id);
  }

  @Put(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.update(id, dto, user?.id);
  }

  @Patch(":id/estado")
  updateEstado(
    @Param("id") id: string,
    @Body() dto: UpdateEstadoCasoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Caso> {
    return this.casosService.updateEstado(id, dto, user?.id);
  }

  @Post(":id/actuaciones")
  addActuacion(
    @Param("id") id: string,
    @Body() dto: CreateActuacionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CasoActuacion> {
    return this.casosService.addActuacion(id, dto, user?.id);
  }

  @Delete(":id")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.casosService.remove(id);
  }
}
