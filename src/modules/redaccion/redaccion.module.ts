import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { IaModule } from "../ia/ia.module";
import { NormasModule } from "../normas/normas.module";
import { BorradoresController } from "./borradores.controller";
import { BorradoresService } from "./borradores.service";
import { OrquestadorService } from "./orquestador.service";
import { RedaccionController } from "./redaccion.controller";
import { RedaccionService } from "./redaccion.service";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    IaModule,
    NormasModule,
    TypeOrmModule.forFeature([Caso, IaFlujo, IaBorrador, IaTarea]),
  ],
  controllers: [RedaccionController, BorradoresController],
  providers: [RedaccionService, BorradoresService, OrquestadorService],
  exports: [RedaccionService, BorradoresService],
})
export class RedaccionModule {}
