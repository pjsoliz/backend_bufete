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
} from "@nestjs/common";
import { CitasService } from "./citas.service";
import {
  CreateCitaDto,
  UpdateCitaDto,
  UpdateEstadoCitaDto,
  FilterCitasDto,
} from "./dto/cita.dto";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { alcanceDe } from "../../common/utils/alcance";
import { Cita } from "../../entities/cita.entity";

@Controller("citas")
@Roles("admin", "abogado")
export class CitasController {
  constructor(private readonly citasService: CitasService) {}

  @Post()
  async create(
    @Body() createCitaDto: CreateCitaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    const alcance = alcanceDe(user);
    // Un abogado no puede atribuir la cita a otra cuenta
    if (alcance || !createCitaDto.creadoPorUsuarioId) {
      createCitaDto.creadoPorUsuarioId = user.id;
    }
    return this.citasService.create(createCitaDto, alcance);
  }

  @Get()
  async findAll(
    @Query() filterDto: FilterCitasDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita[]> {
    return this.citasService.findAll(filterDto, alcanceDe(user));
  }

  @Get("abogado/:id")
  async findByAbogado(
    @Param("id") abogadoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita[]> {
    return this.citasService.findByAbogado(abogadoId, alcanceDe(user));
  }

  @Get("cliente/:id")
  async findByCliente(
    @Param("id") clienteId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita[]> {
    return this.citasService.findByCliente(clienteId, alcanceDe(user));
  }

  @Get(":id")
  async findOne(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    return this.citasService.findOne(id, alcanceDe(user));
  }

  @Put(":id")
  async update(
    @Param("id") id: string,
    @Body() updateCitaDto: UpdateCitaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    return this.citasService.update(id, updateCitaDto, alcanceDe(user));
  }

  @Patch(":id/estado")
  async updateEstado(
    @Param("id") id: string,
    @Body() updateEstadoDto: UpdateEstadoCitaDto,
    @CurrentUser() user: AuthUser,
  ): Promise<Cita> {
    return this.citasService.updateEstado(
      id,
      updateEstadoDto,
      alcanceDe(user),
      user.id,
    );
  }

  @Delete(":id")
  async remove(
    @Param("id") id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ message: string }> {
    return this.citasService.remove(id, alcanceDe(user), user.id);
  }
}
