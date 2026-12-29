import { Body, Controller, Get, HttpCode, Param, ParseEnumPipe, Post } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Public, Roles } from "../../auth/decorators/auth.decorators";
import { PermitidoEnLectura } from "../../common/decorators/permitido-en-lectura";
import { AceptarLegalDto } from "./dto/legal.dto";
import { LegalService } from "./legal.service";
import { DOCUMENTOS_LEGALES, DocumentoLegal, EstadoAceptacion, NombreDocumento } from "./legal.types";

const NOMBRES = Object.fromEntries(DOCUMENTOS_LEGALES.map((n) => [n, n]));

@Controller("legal")
export class LegalController {
  constructor(private readonly legal: LegalService) {}

  /** ¿Le falta a esta cuenta aceptar los textos vigentes? Va antes que `:documento`. */
  @Get("aceptacion")
  @Roles("abogado")
  estado(@CurrentUser() user: AuthUser): Promise<EstadoAceptacion> {
    return this.legal.estado(user.id);
  }

  @Post("aceptacion")
  @HttpCode(204)
  @Roles("abogado")
  @PermitidoEnLectura()
  aceptar(@Body() dto: AceptarLegalDto, @CurrentUser() user: AuthUser): Promise<void> {
    return this.legal.aceptar(user.id, dto.huella);
  }

  @Public()
  @Get(":documento")
  documento(@Param("documento", new ParseEnumPipe(NOMBRES)) documento: NombreDocumento): DocumentoLegal {
    return this.legal.documento(documento);
  }
}
