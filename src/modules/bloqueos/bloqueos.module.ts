import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { BloqueoHorario } from "../../entities/bloqueo-horario.entity";
import { BloqueosController } from "./bloqueos.controller";
import { BloqueosService } from "./bloqueos.service";

@Module({
  imports: [TypeOrmModule.forFeature([BloqueoHorario])],
  controllers: [BloqueosController],
  providers: [BloqueosService],
})
export class BloqueosModule {}
