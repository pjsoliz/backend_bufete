import { Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { Caso } from "../../entities/caso.entity";
import { IaAuditoria } from "../../entities/ia-auditoria.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { NormasModule } from "../normas/normas.module";
import { GuardiaEnvioService } from "./guardia-envio.service";
import { IaAuditoriaService } from "./ia-auditoria.service";
import { IaColaService } from "./ia-cola.service";
import { leerConfigIa, PROVEEDORES_ADMITIDOS } from "./ia-config";
import { IaController } from "./ia.controller";
import { IaService } from "./ia.service";
import { LLM_PROVIDER, LlmProvider } from "./proveedores/llm-provider";
import { ProveedorFalso } from "./proveedores/proveedor-falso";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    NormasModule,
    TypeOrmModule.forFeature([IaTarea, IaAuditoria, Anonimizacion, Caso]),
  ],
  controllers: [IaController],
  exports: [IaColaService, GuardiaEnvioService, IaAuditoriaService],
  providers: [
    IaService,
    IaColaService,
    GuardiaEnvioService,
    IaAuditoriaService,
    {
      // El proveedor va detrás de LlmProvider. Hoy solo existe el falso; otro valor impide arrancar.
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): LlmProvider => {
        const { proveedor } = leerConfigIa(config);
        if (!PROVEEDORES_ADMITIDOS.includes(proveedor)) {
          throw new Error(`IA_PROVEEDOR=${proveedor} no está admitido (solo: ${PROVEEDORES_ADMITIDOS.join(", ")})`);
        }
        return new ProveedorFalso();
      },
    },
  ],
})
export class IaModule {}
