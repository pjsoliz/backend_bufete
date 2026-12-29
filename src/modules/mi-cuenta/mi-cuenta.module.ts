import { Module } from "@nestjs/common";
import { AuthModule } from "../../auth/auth.module";
import { AgenteModule } from "../agente/agente.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { RedaccionModule } from "../redaccion/redaccion.module";
import { SuscripcionesModule } from "../suscripciones/suscripciones.module";
import { BorradoService } from "./borrado.service";
import { EventosCuentaService } from "./eventos-cuenta.service";
import { ExportacionService } from "./exportacion.service";
import { MiCuentaController } from "./mi-cuenta.controller";

@Module({
  imports: [AuthModule, SuscripcionesModule, DocumentosModule, RedaccionModule, AgenteModule],
  controllers: [MiCuentaController],
  providers: [ExportacionService, BorradoService, EventosCuentaService],
})
export class MiCuentaModule {}
