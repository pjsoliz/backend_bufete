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
import { alcanceDe } from "../../common/utils/alcance";
import { Cliente } from "../../entities/cliente.entity";
import { ClienteConActividad, ClientesService, FiltroEstadoCliente } from "./clientes.service";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";

@Controller("clientes")
@Roles("admin", "abogado")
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
  findAll(
    @CurrentUser() user: AuthUser,
    @Query("busqueda") busqueda?: string,
    @Query("estado") estado?: string,
  ): Promise<ClienteConActividad[]> {
    return this.clientesService.findAll(alcanceDe(user), busqueda, estado as FiltroEstadoCliente | undefined);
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

  /** Borrar un cliente arrastra sus citas y casos: solo el admin. */
  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.clientesService.remove(id);
  }
}
