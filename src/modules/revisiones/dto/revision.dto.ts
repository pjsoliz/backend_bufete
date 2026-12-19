import { ApiPropertyOptional } from "@nestjs/swagger";
import { IsOptional, IsString, IsUUID, Matches } from "class-validator";
import { CitaVerificada } from "../../../entities/ia-borrador.entity";
import { EstadoRevision } from "../../../entities/ia-revision.entity";
import { EstadoTareaIa } from "../../../entities/ia-tarea.entity";
import { SalidaRevisor } from "../../ia/redaccion-tipos";

/** `POST /casos/:casoId/revisiones`: se indica exactamente uno de `borradorId` y `documentoId`. */
export class CrearRevisionDto {
  @ApiPropertyOptional({ description: "Borrador del caso que se revisa" })
  @IsOptional()
  @IsUUID("4")
  borradorId?: string;

  @ApiPropertyOptional({ description: "Documento revisado (anonimizado) del caso que se revisa" })
  @IsOptional()
  @IsUUID("4")
  documentoId?: string;

  @ApiPropertyOptional({
    description:
      "Huella (HMAC hex de 64) del texto anonimizado que el abogado confirmó. Solo hace falta si el borrador fue editado a mano: el texto editado se anonimiza y el abogado debe revisarlo (409 `confirmar_anonimizacion`)",
  })
  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: "La huella debe ser hexadecimal de 64 caracteres" })
  huella?: string;
}

/** Opciones de `RevisionesService.crear` (la llamada sin HTTP). */
export interface OpcionesRevision {
  /** Escenario de prueba ya validado (`x-ia-escenario`); null en producción. */
  escenario?: string | null;
}

export interface ConteoSeveridades {
  rojo: number;
  amarillo: number;
  verde: number;
}

export interface RevisionProgreso {
  etapa: "revisando" | "terminado";
  /** Estado de la tarea del revisor; null si ya no existe. */
  tareaEstado: EstadoTareaIa | null;
}

/** Revisión crítica tal como se devuelve (rehidratada para el abogado del caso o el admin). */
export interface RevisionVista {
  id: string;
  casoId: string;
  /** Exactamente uno de los dos es null. */
  borradorId: string | null;
  documentoId: string | null;
  estado: EstadoRevision;
  /** `riesgo_residual`, `salida_invalida`, `error_proveedor`, `tope_diario`, `tarea_perdida`... cuando `estado` es `fallido`. */
  errorCodigo: string | null;
  progreso: RevisionProgreso;
  /** Resultado del coordinador con los hallazgos por severidad; null mientras no termine bien. */
  resultado: SalidaRevisor | null;
  /** Cuántos hallazgos hay de cada severidad (null mientras no haya resultado). */
  conteo: ConteoSeveridades | null;
  /** Citas del texto revisado y del resultado, verificadas contra el corpus. */
  citas: CitaVerificada[];
  advertencias: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface RevisionResumen {
  id: string;
  estado: EstadoRevision;
  origen: "borrador" | "documento";
  borradorId: string | null;
  documentoId: string | null;
  conteo: ConteoSeveridades | null;
  createdAt: Date;
}
