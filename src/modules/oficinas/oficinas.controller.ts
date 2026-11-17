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
import { Oficina } from "../../entities/oficina.entity";
import { CreateOficinaDto, UpdateOficinaDto } from "./dto/oficina.dto";
import { OficinasService } from "./oficinas.service";

@Controller("oficinas")
export class OficinasController {
  constructor(private readonly oficinasService: OficinasService) {}

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateOficinaDto): Promise<Oficina> {
    return this.oficinasService.create(dto);
  }

  @Get()
  findAll(@Query("activo") activo?: string): Promise<Oficina[]> {
    return this.oficinasService.findAll(parseOptionalBoolean(activo));
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<Oficina> {
    return this.oficinasService.findOne(id);
  }

  @Put(":id")
  @Roles("admin")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateOficinaDto,
  ): Promise<Oficina> {
    return this.oficinasService.update(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.oficinasService.remove(id);
  }
}
