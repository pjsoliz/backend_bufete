import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Cita } from "../../entities/cita.entity";
import { DesempenoService } from "./desempeno.service";
import { PlataformaService } from "./plataforma.service";
import { ReportesController } from "./reportes.controller";
import { ReportesService } from "./reportes.service";

@Module({
  imports: [TypeOrmModule.forFeature([Cita])],
  controllers: [ReportesController],
  providers: [ReportesService, DesempenoService, PlataformaService],
  exports: [ReportesService],
})
export class ReportesModule {}
