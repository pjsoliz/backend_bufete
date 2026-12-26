import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { AreaDerecho } from "../../entities/area-derecho.entity";
import { Caso } from "../../entities/caso.entity";
import { Cliente } from "../../entities/cliente.entity";
import { IaAuditoria } from "../../entities/ia-auditoria.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { CasosModule } from "../casos/casos.module";
import { CitasModule } from "../citas/citas.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { AdmisionesController } from "./admisiones.controller";
import { AdmisionesService } from "./admisiones.service";
import { TraspasoDocumentosService } from "./traspaso-documentos.service";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    CasosModule,
    CitasModule,
    TypeOrmModule.forFeature([Caso, Cliente, Abogado, IaTarea, IaAuditoria, AreaDerecho]),
  ],
  controllers: [AdmisionesController],
  providers: [AdmisionesService, TraspasoDocumentosService],
})
export class AdmisionesModule {}
