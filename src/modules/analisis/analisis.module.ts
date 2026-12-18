import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { IaAnalisis } from "../../entities/ia-analisis.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { IaModule } from "../ia/ia.module";
import { NormasModule } from "../normas/normas.module";
import { RedaccionModule } from "../redaccion/redaccion.module";
import { AnalisisController } from "./analisis.controller";
import { AnalisisService } from "./analisis.service";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    IaModule,
    NormasModule,
    RedaccionModule,
    TypeOrmModule.forFeature([Caso, IaAnalisis, IaFlujo, IaTarea]),
  ],
  controllers: [AnalisisController],
  providers: [AnalisisService],
  exports: [AnalisisService],
})
export class AnalisisModule {}
