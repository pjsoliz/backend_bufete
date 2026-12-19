import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaRevision } from "../../entities/ia-revision.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { IaModule } from "../ia/ia.module";
import { NormasModule } from "../normas/normas.module";
import { RevisionesController } from "./revisiones.controller";
import { RevisionesService } from "./revisiones.service";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    IaModule,
    NormasModule,
    TypeOrmModule.forFeature([Caso, IaBorrador, IaFlujo, IaRevision, IaTarea]),
  ],
  controllers: [RevisionesController],
  providers: [RevisionesService],
  exports: [RevisionesService],
})
export class RevisionesModule {}
