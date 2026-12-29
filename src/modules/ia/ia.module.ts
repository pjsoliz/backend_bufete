import { Logger, Module } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { TypeOrmModule } from "@nestjs/typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { Caso } from "../../entities/caso.entity";
import { IaAuditoria } from "../../entities/ia-auditoria.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionModule } from "../anonimizacion/anonimizacion.module";
import { DocumentosModule } from "../documentos/documentos.module";
import { NormasModule } from "../normas/normas.module";
import { SuscripcionesModule } from "../suscripciones/suscripciones.module";
import { GuardiaEnvioService } from "./guardia-envio.service";
import { IaAuditoriaService } from "./ia-auditoria.service";
import { IaColaService } from "./ia-cola.service";
import { GEMINI_TIMEOUT_DEFECTO_MS, leerConfigIa, PROVEEDORES_ADMITIDOS } from "./ia-config";
import { IaController } from "./ia.controller";
import { IaEstadoController } from "./ia-estado.controller";
import { IaService } from "./ia.service";
import { LLM_PROVIDER, LlmProvider } from "./proveedores/llm-provider";
import { ProveedorFalso } from "./proveedores/proveedor-falso";
import { GEMINI_MODELO_DEFECTO, GEMINI_MODELO_RESPALDO_DEFECTO, GEMINI_PRESUPUESTO_DEFECTO, ProveedorGemini } from "./proveedores/proveedor-gemini";

@Module({
  imports: [
    DocumentosModule,
    AnonimizacionModule,
    NormasModule,
    SuscripcionesModule,
    TypeOrmModule.forFeature([IaTarea, IaAuditoria, Anonimizacion, Caso]),
  ],
  controllers: [IaController, IaEstadoController],
  exports: [IaColaService, GuardiaEnvioService, IaAuditoriaService],
  providers: [
    IaService,
    IaColaService,
    GuardiaEnvioService,
    IaAuditoriaService,
    {
      // El proveedor va detrás de LlmProvider: «falso» (pruebas) o «gemini»; otro valor impide arrancar.
      provide: LLM_PROVIDER,
      inject: [ConfigService],
      useFactory: (config: ConfigService): LlmProvider => {
        const { proveedor } = leerConfigIa(config);
        if (!PROVEEDORES_ADMITIDOS.includes(proveedor)) {
          throw new Error(`IA_PROVEEDOR=${proveedor} no está admitido (solo: ${PROVEEDORES_ADMITIDOS.join(", ")})`);
        }
        if (proveedor === "gemini") {
          const apiKey = (config.get<string>("GEMINI_API_KEY") ?? "").trim();
          if (!apiKey) throw new Error("IA_PROVEEDOR=gemini requiere definir GEMINI_API_KEY en el .env");
          const modelo = (config.get<string>("GEMINI_MODELO") ?? "").trim() || GEMINI_MODELO_DEFECTO;
          const timeout = Number(config.get("GEMINI_TIMEOUT_MS"));
          new Logger("IaModule").warn(
            "Proveedor de IA Gemini activo. En el nivel gratuito Google puede usar los datos para mejorar sus productos: use solo documentos ficticios.",
          );
          const presupuesto = Number(config.get("GEMINI_PRESUPUESTO_RAZONAMIENTO"));
          return new ProveedorGemini({
            presupuestoRazonamiento:
              config.get("GEMINI_PRESUPUESTO_RAZONAMIENTO") !== undefined && Number.isInteger(presupuesto) && presupuesto >= 0
                ? presupuesto
                : GEMINI_PRESUPUESTO_DEFECTO,
            apiKey,
            modelo,
            // GEMINI_MODELO_RESPALDO vacío ("") desactiva el respaldo.
            modeloRespaldo: (config.get<string>("GEMINI_MODELO_RESPALDO") ?? GEMINI_MODELO_RESPALDO_DEFECTO).trim(),
            timeoutMs: Number.isInteger(timeout) && timeout > 0 ? timeout : GEMINI_TIMEOUT_DEFECTO_MS,
          });
        }
        return new ProveedorFalso();
      },
    },
  ],
})
export class IaModule {}
