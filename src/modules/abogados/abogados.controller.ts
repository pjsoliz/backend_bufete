import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { parseOptionalBoolean } from "../../common/utils/parse-optional-boolean";
import { Abogado } from "../../entities/abogado.entity";
import { AbogadosService } from "./abogados.service";
import { CreateAbogadoDto, UpdateAbogadoDto } from "./dto/abogado.dto";

@Controller("abogados")
export class AbogadosController {
  constructor(private readonly abogadosService: AbogadosService) {}

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateAbogadoDto): Promise<Abogado> {
    return this.abogadosService.create(dto);
  }

  /** Las fichas de todos son la cartera de la plataforma: un abogado solo recibe la suya. */
  @Get()
  findAll(
    @CurrentUser() user: AuthUser,
    @Query("activo") activo?: string,
    @Query("busqueda") busqueda?: string,
  ): Promise<Abogado[]> {
    return this.abogadosService.findAll(user, parseOptionalBoolean(activo), busqueda);
  }

  @Get(":id")
  findOne(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Abogado> {
    return this.abogadosService.findOneVisible(id, user);
  }

  @Put(":id")
  @Roles("admin")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateAbogadoDto,
  ): Promise<Abogado> {
    return this.abogadosService.update(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.abogadosService.remove(id);
  }
}
