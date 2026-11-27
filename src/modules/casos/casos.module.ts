import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import { CasosController } from "./casos.controller";
import { CasosService } from "./casos.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Caso,
      CasoDocumento,
      CasoActuacion,
      Cliente,
      Abogado,
    ]),
  ],
  controllers: [CasosController],
  providers: [CasosService],
  exports: [CasosService],
})
export class CasosModule {}
