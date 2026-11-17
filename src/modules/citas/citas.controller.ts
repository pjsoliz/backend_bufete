import {
  Controller,
  Get,
  Post,
  Body,
  Patch,
  Param,
  Delete,
  Query,
  Put,
  HttpCode,
  HttpStatus,
} from "@nestjs/common";
import { CitasService } from "./citas.service";
import {
  CreateCitaDto,
  UpdateCitaDto,
  UpdateEstadoCitaDto,
  FilterCitasDto,
} from "./dto/cita.dto";
import { CurrentUser, Public } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { Cita } from "../../entities/cita.entity";

@Controller("citas")
export class CitasController {
  constructor(private readonly citasService: CitasService) {}

  @Post()
  async create(
    @Body() createCitaDto: CreateCitaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    if (!createCitaDto.creadoPorUsuarioId && user?.id) {
      createCitaDto.creadoPorUsuarioId = user.id;
    }
    return this.citasService.create(createCitaDto);
  }

  @Get()
  async findAll(@Query() filterDto: FilterCitasDto): Promise<Cita[]> {
    return this.citasService.findAll(filterDto);
  }

  @Get("abogado/:id")
  async findByAbogado(@Param("id") abogadoId: string): Promise<Cita[]> {
    return this.citasService.findByAbogado(abogadoId);
  }

  @Get("cliente/:id")
  async findByCliente(@Param("id") clienteId: string): Promise<Cita[]> {
    return this.citasService.findByCliente(clienteId);
  }

  /**
   * Notifica el cambio de estado de una cita vía webhook.
   * Usado por el frontend tras actualizar el estado.
   */
  @Public()
  @Post("notificar-cambio-estado")
  @HttpCode(HttpStatus.CREATED)
  async notificarCambioEstado(@Body() body: any) {
    return this.citasService.notificarCambioEstado(body);
  }

  @Get(":id")
  async findOne(@Param("id") id: string): Promise<Cita> {
    return this.citasService.findOne(id);
  }

  @Put(":id")
  async update(
    @Param("id") id: string,
    @Body() updateCitaDto: UpdateCitaDto,
  ): Promise<Cita> {
    return this.citasService.update(id, updateCitaDto);
  }

  @Patch(":id/estado")
  async updateEstado(
    @Param("id") id: string,
    @Body() updateEstadoDto: UpdateEstadoCitaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    return this.citasService.updateEstado(id, updateEstadoDto, user?.id);
  }

  @Delete(":id")
  async remove(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ message: string }> {
    return this.citasService.remove(id, user?.id);
  }
}
