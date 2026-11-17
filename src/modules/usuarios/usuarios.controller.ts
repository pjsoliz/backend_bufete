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
import { Roles } from "../../auth/decorators/auth.decorators";
import { parseOptionalBoolean } from "../../common/utils/parse-optional-boolean";
import { UsuarioPublico } from "../../common/utils/usuario";
import { Usuario } from "../../entities/usuario.entity";
import { CreateUsuarioDto, UpdateUsuarioDto } from "./dto/usuario.dto";
import { UsuariosService } from "./usuarios.service";

@Controller("usuarios")
@Roles("admin")
export class UsuariosController {
  constructor(private readonly usuariosService: UsuariosService) {}

  @Post()
  create(@Body() dto: CreateUsuarioDto): Promise<UsuarioPublico> {
    return this.usuariosService.create(dto);
  }

  @Get()
  findAll(
    @Query("activo") activo?: string,
    @Query("busqueda") busqueda?: string,
  ): Promise<Usuario[]> {
    return this.usuariosService.findAll(parseOptionalBoolean(activo), busqueda);
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<Usuario> {
    return this.usuariosService.findOne(id);
  }

  @Put(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateUsuarioDto,
  ): Promise<Usuario> {
    return this.usuariosService.update(id, dto);
  }

  @Delete(":id")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.usuariosService.remove(id);
  }
}
