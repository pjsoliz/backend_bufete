import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Caso } from "../../entities/caso.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import { Cita } from "../../entities/cita.entity";
import { CasosController } from "./casos.controller";
import { CasosService } from "./casos.service";
import { ConsentimientoService } from "./consentimiento.service";

@Module({
  imports: [
    TypeOrmModule.forFeature([
      Caso,
      CasoDocumento,
      CasoActuacion,
      Cliente,
      Abogado,
      Cita,
    ]),
  ],
  controllers: [CasosController],
  providers: [CasosService, ConsentimientoService],
  exports: [CasosService],
})
export class CasosModule {}
