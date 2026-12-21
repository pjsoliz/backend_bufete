import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { BloqueoHorario } from "../../entities/bloqueo-horario.entity";
import { BloqueosController } from "./bloqueos.controller";
import { BloqueosService } from "./bloqueos.service";

@Module({
  imports: [TypeOrmModule.forFeature([BloqueoHorario, Abogado])],
  controllers: [BloqueosController],
  providers: [BloqueosService],
})
export class BloqueosModule {}
