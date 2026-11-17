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
import { AreaDerecho } from "../../entities/area-derecho.entity";
import { AreasDerechoService } from "./areas-derecho.service";
import {
  CreateAreaDerechoDto,
  UpdateAreaDerechoDto,
} from "./dto/area-derecho.dto";

@Controller("areas-derecho")
export class AreasDerechoController {
  constructor(private readonly areasDerechoService: AreasDerechoService) {}

  @Post()
  @Roles("admin")
  create(@Body() dto: CreateAreaDerechoDto): Promise<AreaDerecho> {
    return this.areasDerechoService.create(dto);
  }

  @Get()
  findAll(@Query("activo") activo?: string): Promise<AreaDerecho[]> {
    return this.areasDerechoService.findAll(parseOptionalBoolean(activo));
  }

  @Get(":id")
  findOne(@Param("id") id: string): Promise<AreaDerecho> {
    return this.areasDerechoService.findOne(id);
  }

  @Put(":id")
  @Roles("admin")
  update(
    @Param("id") id: string,
    @Body() dto: UpdateAreaDerechoDto,
  ): Promise<AreaDerecho> {
    return this.areasDerechoService.update(id, dto);
  }

  @Delete(":id")
  @Roles("admin")
  remove(@Param("id") id: string): Promise<{ message: string }> {
    return this.areasDerechoService.remove(id);
  }
}
