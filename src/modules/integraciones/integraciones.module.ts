import { Module } from "@nestjs/common";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Cita } from "../../entities/cita.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import { CitasModule } from "../citas/citas.module";
import { IntegracionesController } from "./integraciones.controller";
import { IntegracionesService } from "./integraciones.service";
import { N8nWebhookGuard } from "./n8n-webhook.guard";

@Module({
  imports: [TypeOrmModule.forFeature([Cita, Cliente, Abogado]), CitasModule],
  controllers: [IntegracionesController],
  providers: [IntegracionesService, N8nWebhookGuard],
  exports: [IntegracionesService],
})
export class IntegracionesModule {}
