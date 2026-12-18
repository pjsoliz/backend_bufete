import {
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UseInterceptors,
} from "@nestjs/common";
import { ApiTags } from "@nestjs/swagger";
import { Response } from "express";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import { BorradoresService } from "./borradores.service";
import {
  AprobarBorradorDto,
  BorradorResumen,
  BorradorVista,
  EditarBorradorDto,
} from "./dto/redaccion.dto";
import { MIME_DOCX } from "./docx";

@ApiTags("borradores")
@Controller("casos/:casoId/borradores")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class BorradoresController {
  constructor(private readonly servicio: BorradoresService) {}

  @Get()
  listar(@Param("casoId", ParseUUIDPipe) casoId: string, @CurrentUser() user: AuthUser): Promise<BorradorResumen[]> {
    return this.servicio.listar(casoId, alcanceDe(user));
  }

  @Get(":id")
  obtener(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BorradorVista> {
    return this.servicio.obtener(casoId, id, alcanceDe(user), user.id);
  }

  @Put(":id")
  editar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: EditarBorradorDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BorradorVista> {
    return this.servicio.editar(casoId, id, dto, alcanceDe(user), user.id);
  }

  @Post(":id/aprobar")
  @HttpCode(200)
  aprobar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @Body() dto: AprobarBorradorDto,
    @CurrentUser() user: AuthUser,
  ): Promise<BorradorVista> {
    return this.servicio.aprobar(casoId, id, dto, alcanceDe(user), user.id);
  }

  @Post(":id/descartar")
  @HttpCode(200)
  descartar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
  ): Promise<BorradorVista> {
    return this.servicio.descartar(casoId, id, alcanceDe(user), user.id);
  }

  @Get(":id/docx")
  async docx(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("id", ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthUser,
    @Res({ passthrough: true }) res: Response,
    @Query("formato") formato?: string,
  ): Promise<StreamableFile> {
    if (formato !== undefined && formato !== "simple" && formato !== "forense") {
      throw new BadRequestException("El formato debe ser simple o forense");
    }
    const { nombre, buffer } = await this.servicio.docx(
      casoId,
      id,
      alcanceDe(user),
      user.id,
      formato === "forense" ? "forense" : "simple",
    );
    res.set({
      "Content-Type": MIME_DOCX,
      "Content-Disposition": `attachment; filename="${nombre}"`,
      "X-Content-Type-Options": "nosniff",
    });
    return new StreamableFile(buffer);
  }
}
