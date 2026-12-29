import { Module } from "@nestjs/common";
import { CorreoModule } from "../correo/correo.module";
import { AvisosVencimientoService } from "./avisos-vencimiento.service";
import { PlanesService } from "./planes.service";
import { PlanesController, SuscripcionesController } from "./suscripciones.controller";
import { SuscripcionesService } from "./suscripciones.service";

@Module({
  imports: [CorreoModule],
  controllers: [PlanesController, SuscripcionesController],
  providers: [PlanesService, SuscripcionesService, AvisosVencimientoService],
  exports: [SuscripcionesService],
})
export class SuscripcionesModule {}
