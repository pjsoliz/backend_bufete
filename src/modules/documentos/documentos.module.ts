import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { DocumentosController } from "./documentos.controller";
import { DocumentosService } from "./documentos.service";

@Module({
  imports: [TypeOrmModule.forFeature([Caso, CasoDocumento, CasoActuacion])],
  controllers: [DocumentosController],
  providers: [DocumentosService],
})
export class DocumentosModule {}
