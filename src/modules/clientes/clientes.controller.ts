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
import { Cliente } from "../../entities/cliente.entity";
import { ClientesService } from "./clientes.service";
import { CreateClienteDto, UpdateClienteDto } from "./dto/cliente.dto";

@Controller("clientes")
export class ClientesController {
  constructor(private readonly clientesService: ClientesService) {}

  @Post()
  create(@Body() dto: CreateClienteDto): Promise<Cliente> {
    return this.clientesService.create(dto);
  }

  @Get()
  findAll(@Query("busqueda") busqueda?: string): Promise<Cliente[]> {
    return this.clientesService.findAll(busqueda);
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<Cliente> {
    return this.clientesService.findOne(id);
  }

  @Put(":id")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateClienteDto,
  ): Promise<Cliente> {
    return this.clientesService.update(id, dto);
  }

  @Delete(":id")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.clientesService.remove(id);
  }
}
