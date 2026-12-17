import { Controller, Get, Query } from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Roles } from "../../auth/decorators/auth.decorators";
import { BuscarNormasDto, ResultadoBusquedaNorma } from "./dto/buscar-normas.dto";
import { NormasService } from "./normas.service";

@ApiTags("normas")
@Controller("normas")
@Roles("admin", "abogado")
export class NormasController {
  constructor(private readonly servicio: NormasService) {}

  @Get("buscar")
  buscar(@Query() dto: BuscarNormasDto): Promise<ResultadoBusquedaNorma[]> {
    return this.servicio.buscar(dto);
  }
}
