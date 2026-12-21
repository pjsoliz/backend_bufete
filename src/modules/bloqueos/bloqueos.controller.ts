import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { alcanceDe } from "../../common/utils/alcance";
import { BloqueosService } from "./bloqueos.service";
import { BloqueoRespuesta, CreateBloqueoDto, FilterBloqueosDto } from "./dto/bloqueo.dto";

@Controller("bloqueos")
@Roles("admin", "abogado")
export class BloqueosController {
  constructor(private readonly bloqueosService: BloqueosService) {}

  @Get()
  listar(@Query() filtro: FilterBloqueosDto, @CurrentUser() user: AuthUser): Promise<BloqueoRespuesta[]> {
    return this.bloqueosService.listar(filtro, alcanceDe(user));
  }

  @Post()
  crear(@Body() dto: CreateBloqueoDto, @CurrentUser() user: AuthUser): Promise<BloqueoRespuesta> {
    return this.bloqueosService.crear(dto, alcanceDe(user), user.id);
  }

  @Delete(":id")
  @HttpCode(204)
  eliminar(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<void> {
    return this.bloqueosService.eliminar(id, alcanceDe(user), user.id);
  }
}
