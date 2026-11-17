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
import { TipoCita } from "../../entities/tipo-cita.entity";
import { CreateTipoCitaDto, UpdateTipoCitaDto } from "./dto/tipo-cita.dto";
import { TiposCitaService } from "./tipos-cita.service";

@Controller("tipos-cita")
export class TiposCitaController {
  constructor(private readonly tiposCitaService: TiposCitaService) {}

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateTipoCitaDto): Promise<TipoCita> {
    return this.tiposCitaService.create(dto);
  }

  @Get()
  findAll(@Query("activo") activo?: string): Promise<TipoCita[]> {
    return this.tiposCitaService.findAll(parseOptionalBoolean(activo));
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<TipoCita> {
    return this.tiposCitaService.findOne(id);
  }

  @Put(":id")
  @Roles("admin")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateTipoCitaDto,
  ): Promise<TipoCita> {
    return this.tiposCitaService.update(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.tiposCitaService.remove(id);
  }
}
