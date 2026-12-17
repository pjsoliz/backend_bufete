import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { AuditoriaDocumento } from "../../entities/auditoria-documento.entity";
import { Caso } from "../../entities/caso.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { AuditoriaDocumentosService } from "./auditoria-documentos.service";
import { DocumentosController } from "./documentos.controller";
import { DocumentosService } from "./documentos.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Caso,
      CasoDocumento,
      CasoActuacion,
      Anonimizacion,
      AuditoriaDocumento,
    ]),
  ],
  controllers: [DocumentosController],
  providers: [DocumentosService, AuditoriaDocumentosService],
  exports: [DocumentosService, AuditoriaDocumentosService],
})
export class DocumentosModule {}
