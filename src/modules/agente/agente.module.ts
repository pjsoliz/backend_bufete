import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { Caso } from "../../entities/caso.entity";
import { IaConversacion } from "../../entities/ia-conversacion.entity";
import { IaMensaje } from "../../entities/ia-mensaje.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { IaModule } from "../ia/ia.module";
import { NormasModule } from "../normas/normas.module";
import { AgenteController } from "./agente.controller";
import { AgenteVistasService } from "./agente-vistas.service";
import { AgenteService } from "./agente.service";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    IaModule,
    NormasModule,
    TypeOrmModule.forFeature([Caso, Abogado, IaConversacion, IaMensaje, IaTarea]),
  ],
  controllers: [AgenteController],
  providers: [AgenteService, AgenteVistasService],
  exports: [AgenteVistasService],
})
export class AgenteModule {}
