import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import { CitaVerificada, EstadoBorrador } from "../../../entities/ia-borrador.entity";
import { EstadoFlujo, PasoFlujo, TipoEscrito } from "../../../entities/ia-flujo.entity";
import { EstadoTareaIa } from "../../../entities/ia-tarea.entity";
import {
  ContenidoBorrador,
  EvaluacionJuez,
  InformeContraparte,
  TIPOS_ESCRITO,
} from "../../ia/redaccion-tipos";

/** Máximo de caracteres de las instrucciones del abogado (antes de anonimizar). */
export const MAX_INSTRUCCIONES = 2000;
/** Máximo de caracteres del texto editado de un borrador. */
export const MAX_CONTENIDO_EDITADO = 100_000;

export class CrearFlujoDto {
  @ApiProperty({ enum: TIPOS_ESCRITO })
  @IsIn(TIPOS_ESCRITO, { message: "El tipo de escrito no es válido" })
  tipoEscrito: TipoEscrito;

  @ApiProperty({ type: [String], description: "Documentos revisados del caso (1 a 10)" })
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map((v: unknown) => (typeof v === "string" ? v.toLowerCase() : v)) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  documentoIds: string[];

  @ApiPropertyOptional({ maxLength: MAX_INSTRUCCIONES, description: "Instrucciones del abogado (se anonimizan)" })
  @IsOptional()
  @IsString()
  @MaxLength(MAX_INSTRUCCIONES)
  instrucciones?: string;

  @ApiPropertyOptional({
    description:
      "Huella devuelta por /redaccion/instrucciones/previsualizar. Obligatoria si hay instrucciones: prueba que el abogado revisó el texto anonimizado que se enviará",
  })
  @ValidateIf((o: CrearFlujoDto) => typeof o.instrucciones === "string" && o.instrucciones.trim() !== "")
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: "instruccionesHuella no es válida" })
  instruccionesHuella?: string;
}

export class PrevisualizarInstruccionesDto {
  @ApiProperty({ maxLength: MAX_INSTRUCCIONES })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_INSTRUCCIONES)
  instrucciones: string;
}

/** Instrucciones anonimizadas para que el abogado las revise antes de enviarlas. */
export interface InstruccionesPrevisualizadas {
  textoAnonimo: string;
  /** Posiciones sobre `textoAnonimo` (nunca el valor). Con riesgos, `POST /redaccion` responde 422. */
  riesgos: { categoria: string; inicio: number; fin: number }[];
  /** HMAC-SHA256 del texto anónimo (hex): se devuelve en `instruccionesHuella` al crear el flujo. */
  huella: string;
}

export class EditarBorradorDto {
  @ApiProperty({ maxLength: MAX_CONTENIDO_EDITADO, description: "Texto completo editado (crea una versión nueva)" })
  @IsString()
  @MinLength(1)
  @MaxLength(MAX_CONTENIDO_EDITADO)
  contenidoEditado: string;
}

export class AprobarBorradorDto {
  @ApiPropertyOptional({ description: "Confirma que se aprueba con citas no verificadas o derogadas" })
  // Con la conversión implícita del pipe, «si» pasaría a `true`: se conserva el valor original para que @IsBoolean lo rechace.
  @Transform(({ obj }: { obj: Record<string, unknown> }) => obj.aceptarCitasNoVerificadas)
  @IsOptional()
  @IsBoolean()
  aceptarCitasNoVerificadas?: boolean;
}

/** Flujo de redacción tal como se devuelve (lista y detalle). */
export interface FlujoVista {
  id: string;
  casoId: string;
  tipoEscrito: TipoEscrito;
  documentoIds: string[];
  estado: EstadoFlujo;
  /** Correcciones hechas hasta ahora (0 a `maxVueltas`). */
  vuelta: number;
  maxVueltas: number;
  pasoActual: PasoFlujo;
  /** Estado de la tarea del paso actual; null si ya no existe. */
  tareaEstado: EstadoTareaIa | null;
  /** `tope_diario`, `riesgo_residual`, `salida_invalida`, `error_proveedor`... cuando `estado` es `fallido`. */
  errorCodigo: string | null;
  /** Última versión del borrador creada por el flujo (null mientras no haya ninguna). */
  borradorId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface FlujoDetalleVista extends FlujoVista {
  /** Versiones creadas por el flujo, de la más antigua a la más reciente. */
  borradores: { id: string; version: number; estado: EstadoBorrador; riesgo: string | null }[];
}

export interface BorradorResumen {
  id: string;
  flujoId: string;
  version: number;
  estado: EstadoBorrador;
  tipoEscrito: TipoEscrito;
  /** Riesgo cualitativo del juez (`bajo|medio|alto`). */
  riesgo: string | null;
  /** La versión nació de una edición del abogado. */
  editado: boolean;
  /** Citas `no_verificada` o `derogada`. */
  citasNoVerificadas: number;
  createdAt: Date;
  aprobadoEn: Date | null;
}

export interface BorradorVersion {
  id: string;
  version: number;
  estado: EstadoBorrador;
  riesgo: string | null;
  editado: boolean;
  createdAt: Date;
}

/** Borrador rehidratado (datos reales) para el abogado del caso. */
export interface BorradorVista extends BorradorResumen {
  casoId: string;
  /** Salida del Redactor, rehidratada. */
  contenido: ContenidoBorrador;
  /** Texto editable actual: el del abogado si lo editó o, si no, el del Redactor rehidratado. */
  texto: string;
  informeContraparte: InformeContraparte | null;
  evaluacionJuez: EvaluacionJuez | null;
  citas: CitaVerificada[];
  advertencias: string[];
  /** Todas las versiones del flujo (historial). */
  versiones: BorradorVersion[];
  updatedAt: Date;
}
