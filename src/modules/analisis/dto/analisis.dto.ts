import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsBoolean, IsOptional } from "class-validator";
import { CitaVerificada } from "../../../entities/ia-borrador.entity";
import { EstadoAnalisis } from "../../../entities/ia-analisis.entity";
import { EstadoFlujo, PasoFlujo } from "../../../entities/ia-flujo.entity";
import { EstadoTareaIa } from "../../../entities/ia-tarea.entity";
import { SalidaAnalista, Urgencia } from "../../ia/redaccion-tipos";

export class CrearAnalisisDto {
  @ApiPropertyOptional({ default: true, description: "Si es true (por defecto), al terminar se redacta una respuesta propuesta" })
  // Con la conversión implícita del pipe, «si» pasaría a `true`: se conserva el valor original para que @IsBoolean lo rechace.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.proponerRespuesta)
  @IsOptional()
  @IsBoolean()
  proponerRespuesta?: boolean;
}

/** Opciones de `AnalisisService.analizarDocumento` (la llamada sin HTTP que usará WhatsApp). */
export interface OpcionesAnalisis {
  /** Por defecto true. */
  proponerRespuesta?: boolean;
  /** Escenario de prueba ya validado (`x-ia-escenario`); null en producción. */
  escenario?: string | null;
}

/** Avance del flujo de redacción de la respuesta. */
export interface FlujoProgreso {
  id: string;
  estado: EstadoFlujo;
  pasoActual: PasoFlujo;
  /** Correcciones hechas hasta ahora (0 a `maxVueltas`). */
  vuelta: number;
  maxVueltas: number;
  /** Estado de la tarea del paso actual; null si ya no existe. */
  tareaEstado: EstadoTareaIa | null;
  errorCodigo: string | null;
}

export interface AnalisisProgreso {
  /** `analizando` (el analista trabaja), `respondiendo` (el flujo de la Fase 7 redacta la respuesta) o `terminado`. */
  etapa: "analizando" | "respondiendo" | "terminado";
  /** Estado de la tarea del analista; null si ya no existe. */
  tareaEstado: EstadoTareaIa | null;
  /** El flujo de la respuesta propuesta; null si no hay (todavía). */
  flujo: FlujoProgreso | null;
}

/** Elemento de la lista de análisis de un documento. */
export interface AnalisisResumen {
  id: string;
  estado: EstadoAnalisis;
  urgencia: Urgencia | null;
  createdAt: Date;
}

/** Análisis completo para el abogado del caso. `resultado` va REHIDRATADO (datos reales) solo para él (o el admin). */
export interface AnalisisVista {
  id: string;
  casoId: string;
  documentoId: string;
  estado: EstadoAnalisis;
  /** `salida_invalida`, `error_proveedor`, `tope_diario`, `riesgo_residual`... cuando `estado` es `fallido`. */
  errorCodigo: string | null;
  proponerRespuesta: boolean;
  /** `no_requerida` (el analista no ve necesario responder) o el código por el que no hay respuesta propuesta. */
  respuestaCodigo: string | null;
  urgencia: Urgencia | null;
  progreso: AnalisisProgreso;
  /** Salida del analista rehidratada; null mientras no termine (o si falló). */
  resultado: SalidaAnalista | null;
  /** Normas citadas verificadas contra el corpus. */
  citas: CitaVerificada[];
  /** Última versión del borrador de la respuesta (se abre en `/casos/:casoId/borradores/:id`); null si no hay. */
  borradorId: string | null;
  advertencias: string[];
  createdAt: Date;
  updatedAt: Date;
}
