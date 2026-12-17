import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { CasoSeudonimos } from "../../entities/caso-seudonimos.entity";
import { Usuario } from "../../entities/usuario.entity";
import { DocumentosModule } from "../documentos/documentos.module";
import { AnonimizacionController } from "./anonimizacion.controller";
import { AnonimizacionService } from "./anonimizacion.service";

@Module({
  imports: [
    DocumentosModule,
    TypeOrmModule.forFeature([Anonimizacion, CasoSeudonimos, Abogado, Usuario]),
  ],
  controllers: [AnonimizacionController],
  providers: [AnonimizacionService],
  exports: [AnonimizacionService],
})
export class AnonimizacionModule {}
