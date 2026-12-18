import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { ConfigService } from "@nestjs/config";
import { Repository } from "typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { leerConfigIa } from "./ia-config";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";

export type CodigoGuardia =
  | "documento_no_revisado"
  | "documento_desactualizado"
  | "riesgo_residual";

export const CODIGOS_GUARDIA: readonly CodigoGuardia[] = [
  "documento_no_revisado",
  "documento_desactualizado",
  "riesgo_residual",
];

export interface RiesgoPosicion {
  categoria: string;
  inicio: number;
  fin: number;
}

const MENSAJES: Record<CodigoGuardia, string> = {
  documento_no_revisado:
    "El documento no está revisado: anonimízalo y márcalo como revisado antes de enviarlo a la IA",
  documento_desactualizado: "El documento cambió: revísalo de nuevo",
  riesgo_residual:
    "El texto anonimizado aún parece contener datos personales: corrígelos en la pantalla de revisión",
};

/** La guardia bloqueó el envío de un documento. Nunca lleva texto: solo el código y posiciones. */
export class GuardiaBloqueoError extends Error {
  constructor(
    readonly codigo: CodigoGuardia,
    readonly documentoId: string,
    readonly riesgos?: RiesgoPosicion[],
    /** Solo con `documento_no_revisado`: por qué no basta la revisión que tiene. */
    readonly motivo?: "revision_automatica_no_permitida",
  ) {
    super(MENSAJES[codigo]);
    this.name = "GuardiaBloqueoError";
  }
}

/**
 * Guardia de envío: antes de CUALQUIER llamada al proveedor, por cada documento, comprueba que esté revisado, que
 * siga igual que cuando se revisó (recalculado con el mapa actual y los ajustes guardados) y que el escáner de
 * riesgo residual no encuentre nada. Devuelve solo el texto anonimizado.
 */
@Injectable()
export class GuardiaEnvioService {
  private readonly logger = new Logger(GuardiaEnvioService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly anonimizacion: AnonimizacionService,
    @InjectRepository(Anonimizacion)
    private readonly anonimizaciones: Repository<Anonimizacion>,
  ) {}

  async verificar(casoId: string, documentoId: string): Promise<string> {
    const fila = await this.anonimizaciones.findOne({ where: { documentoId } });
    if (!fila || fila.estado !== "revisado") {
      throw new GuardiaBloqueoError("documento_no_revisado", documentoId);
    }
    // La revisión automática solo vale con el proveedor falso (o si IA_REVISION_AUTOMATICA=true): con un proveedor real
    // el documento debe haber sido revisado por una persona.
    if (fila.revisionAutomatica && !fila.revisadoPorUsuarioId && !this.revisionAutomaticaPermitida()) {
      throw new GuardiaBloqueoError("documento_no_revisado", documentoId, undefined, "revision_automatica_no_permitida");
    }
    const actual = await this.anonimizacion.calcularTextoActual(casoId, documentoId);
    if (actual === null || actual !== fila.textoAnonimo) {
      throw new GuardiaBloqueoError("documento_desactualizado", documentoId);
    }
    // Misma función que el campo `riesgos` de la revisión: lo que se ve en pantalla es lo que bloquea.
    const hallazgos = await this.anonimizacion.riesgosDelTexto(casoId, fila.textoAnonimo);
    if (hallazgos.length > 0) {
      this.logger.warn(`Guardia: ${hallazgos.length} riesgo(s) residual(es) en el documento ${documentoId}`);
      throw new GuardiaBloqueoError(
        "riesgo_residual",
        documentoId,
        hallazgos,
      );
    }
    return fila.textoAnonimo;
  }

  /** Devuelve si una revisión automática cuenta como revisión: proveedor falso o IA_REVISION_AUTOMATICA=true. */
  revisionAutomaticaPermitida(): boolean {
    return leerConfigIa(this.config).proveedor === "falso" || this.config.get<string>("IA_REVISION_AUTOMATICA") === "true";
  }
}
