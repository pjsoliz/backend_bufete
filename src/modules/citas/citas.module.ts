import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { CitasService } from "./citas.service";
import { CitasController } from "./citas.controller";
import { DisponibilidadService } from "./disponibilidad.service";
import { Cita } from "../../entities/cita.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";

@Module({
  imports: [TypeOrmModule.forFeature([Cita, Cliente, Abogado])],
  controllers: [CitasController],
  providers: [CitasService, DisponibilidadService],
  exports: [CitasService, DisponibilidadService],
})
export class CitasModule {}
