import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
} from "@nestjs/common";
import { Response } from "express";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { alcanceDe } from "../../common/utils/alcance";
import { CABECERA_TOTAL, leerPagina } from "../../common/utils/paginacion";
import { Cliente } from "../../entities/cliente.entity";
import { ClienteConActividad, ClientesService, FiltroEstadoCliente } from "./clientes.service";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";

@Controller("clientes")
@Roles("abogado")
export class ClientesController {
  constructor(private readonly clientesService: ClientesService) {}

  @Post()
  create(
    @Body() dto: CreateClienteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cliente> {
    return this.clientesService.create(dto, alcanceDe(user));
  }

  @Get()
  async findAll(
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
    @Query("busqueda") busqueda?: string,
    @Query("estado") estado?: string,
    @Query("pagina") pagina?: string,
    @Query("porPagina") porPagina?: string,
  ): Promise<ClienteConActividad[]> {
    const { filas, total } = await this.clientesService.findAll(
      alcanceDe(user),
      busqueda,
      estado as FiltroEstadoCliente | undefined,
      leerPagina(pagina, porPagina),
    );
    res.setHeader(CABECERA_TOTAL, total);
    return filas;
  }

  @Get(":id")
  findOne(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Cliente> {
    return this.clientesService.findOne(id, alcanceDe(user));
  }

  @Put(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateClienteDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cliente> {
    return this.clientesService.update(id, dto, alcanceDe(user));
  }

  /** Archiva al cliente (409 si tiene casos abiertos o citas pendientes). No borra nada. */
  @Post(":id/archivar")
  @HttpCode(200)
  archivar(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<{ message: string }> {
    return this.clientesService.archivar(id, alcanceDe(user));
  }

  @Post(":id/restaurar")
  @HttpCode(200)
  restaurar(@Param("id", ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser): Promise<{ message: string }> {
    return this.clientesService.restaurar(id, alcanceDe(user));
  }

  /** Archiva al cliente. Solo con `?definitivo=true` se eliminan él, sus citas, sus casos y sus archivos. */
  @Delete(":id")
  remove(
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Query("definitivo") definitivo?: string,
  ): Promise<{ message: string }> {
    const alcance = alcanceDe(user);
    return definitivo === "true" ? this.clientesService.remove(id, alcance) : this.clientesService.archivar(id, alcance);
  }
}
