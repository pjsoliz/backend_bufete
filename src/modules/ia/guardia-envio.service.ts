import { Injectable, Logger } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { escanearRiesgoResidual } from "../anonimizacion/motor/motor";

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
    private readonly anonimizacion: AnonimizacionService,
    @InjectRepository(Anonimizacion)
    private readonly anonimizaciones: Repository<Anonimizacion>,
  ) {}

  async verificar(casoId: string, documentoId: string): Promise<string> {
    const fila = await this.anonimizaciones.findOne({ where: { documentoId } });
    if (!fila || fila.estado !== "revisado") {
      throw new GuardiaBloqueoError("documento_no_revisado", documentoId);
    }
    const actual = await this.anonimizacion.calcularTextoActual(casoId, documentoId);
    if (actual === null || actual !== fila.textoAnonimo) {
      throw new GuardiaBloqueoError("documento_desactualizado", documentoId);
    }
    // El escáner recibe los seudónimos válidos del caso: uno con buena forma que no esté en el mapa es un riesgo.
    const validos = await this.anonimizacion.seudonimosDelCaso(casoId);
    const hallazgos = escanearRiesgoResidual(fila.textoAnonimo, validos);
    if (hallazgos.length > 0) {
      this.logger.warn(`Guardia: ${hallazgos.length} riesgo(s) residual(es) en el documento ${documentoId}`);
      throw new GuardiaBloqueoError(
        "riesgo_residual",
        documentoId,
        hallazgos.map((h) => ({ categoria: h.categoria, inicio: h.inicio, fin: h.fin })),
      );
    }
    return fila.textoAnonimo;
  }
}
