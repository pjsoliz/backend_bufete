import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import type { Response } from "express";
import { memoryStorage } from "multer";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { AuthUser } from "../../auth/auth.types";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import {
  DocumentoResumen,
  DocumentoTexto,
  UploadDocumentoDto,
} from "./dto/documento.dto";
import { DocumentosService, TAMANO_MAXIMO_BYTES } from "./documentos.service";

@Controller("casos/:casoId/documentos")
@Roles("admin", "abogado")
@UseInterceptors(NoStoreInterceptor)
export class DocumentosController {
  constructor(private readonly documentosService: DocumentosService) {}

  @Post()
  @UseInterceptors(
    FileInterceptor("archivo", {
      storage: memoryStorage(),
      limits: {
        fileSize: TAMANO_MAXIMO_BYTES,
        files: 1,
        fields: 2,
        fieldSize: 100,
        parts: 3,
        headerPairs: 20,
      },
    }),
  )
  subir(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @UploadedFile() archivo: Express.Multer.File | undefined,
    @Body() dto: UploadDocumentoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<DocumentoResumen> {
    return this.documentosService.subir(
      casoId,
      archivo,
      dto,
      alcanceDe(user),
      user.id,
    );
  }

  @Get()
  listar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<DocumentoResumen[]> {
    return this.documentosService.listar(casoId, alcanceDe(user));
  }

  @Get(":documentoId/texto")
  texto(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<DocumentoTexto> {
    return this.documentosService.texto(
      casoId,
      documentoId,
      alcanceDe(user),
      user.id,
    );
  }

  @Get(":documentoId/archivo")
  async archivo(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
    @Res() res: Response,
  ): Promise<void> {
    await this.documentosService.enviarArchivo(
      casoId,
      documentoId,
      alcanceDe(user),
      user.id,
      res,
    );
  }

  @Delete(":documentoId")
  eliminar(
    @Param("casoId", ParseUUIDPipe) casoId: string,
    @Param("documentoId", ParseUUIDPipe) documentoId: string,
    @CurrentUser() user: AuthUser,
  ): Promise<{ message: string }> {
    return this.documentosService.eliminar(
      casoId,
      documentoId,
      alcanceDe(user),
      user.id,
    );
  }
}
