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
import { TipoCaso } from "../../entities/tipo-caso.entity";
import { CreateTipoCasoDto, UpdateTipoCasoDto } from "./dto/tipo-caso.dto";
import { TiposCasoService } from "./tipos-caso.service";

@Controller("tipos-caso")
export class TiposCasoController {
  constructor(private readonly tiposCasoService: TiposCasoService) {}

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateTipoCasoDto): Promise<TipoCaso> {
    return this.tiposCasoService.create(dto);
  }

  @Get()
  findAll(
    @Query("areaDerechoId") areaDerechoId?: string,
    @Query("activo") activo?: string,
  ): Promise<TipoCaso[]> {
    return this.tiposCasoService.findAll(
      areaDerechoId,
      parseOptionalBoolean(activo),
    );
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<TipoCaso> {
    return this.tiposCasoService.findOne(id);
  }

  @Put(":id")
  @Roles("admin")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateTipoCasoDto,
  ): Promise<TipoCaso> {
    return this.tiposCasoService.update(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.tiposCasoService.remove(id);
  }
}
