import { Module } from "@nestjs/common";
import { PlanesService } from "./planes.service";
import { PlanesController, SuscripcionesController } from "./suscripciones.controller";
import { SuscripcionesService } from "./suscripciones.service";

@Module({
  controllers: [PlanesController, SuscripcionesController],
  providers: [PlanesService, SuscripcionesService],
  exports: [SuscripcionesService],
})
export class SuscripcionesModule {}
