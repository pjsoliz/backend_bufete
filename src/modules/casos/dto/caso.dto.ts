import { Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  ValidateIf,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { MAX_POR_PAGINA } from "../../../common/utils/paginacion";
import {
  AMBITOS_ACTUACION,
  ETAPAS_PROCESALES,
  TIPOS_ACTUACION_MANUAL,
} from "../etapas";

/**
 * Estados que la API de casos acepta. `admision` (ver `ESTADO_ADMISION`) es solo interno: un caso en admisión
 * se maneja únicamente desde `/admisiones`, así que NO está aquí y los DTO lo rechazan.
 */
export const ESTADOS_CASO = [
  "en_evaluacion",
  "en_proceso",
  "audiencia",
  "sentencia",
  "cerrado",
  "archivado",
] as const;

export class CreateCasoDto {
  @IsString()
  @IsNotEmpty({ message: "El título del caso es requerido" })
  @MaxLength(255)
  titulo: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsUUID("4", { message: "El ID del cliente debe ser un UUID válido" })
  @IsNotEmpty({ message: "El cliente es requerido" })
  clienteId: string;

  /** Se acepta por compatibilidad: siempre es el abogado autenticado. */
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  @IsOptional()
  abogadoId?: string;

  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsUUID("4")
  @IsOptional()
  citaOrigenId?: string;

  @IsEnum(ESTADOS_CASO)
  @IsOptional()
  estado?: string;

  @IsEnum(ETAPAS_PROCESALES)
  @IsOptional()
  etapaProcesal?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  nurej?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  juzgado?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "fechaInicio debe tener formato YYYY-MM-DD",
  })
  fechaInicio?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "fechaProximoVencimiento debe tener formato YYYY-MM-DD",
  })
  fechaProximoVencimiento?: string;
}

export class UpdateCasoDto {
  @IsString()
  @IsOptional()
  @MaxLength(255)
  titulo?: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsUUID("4")
  @ValidateIf((_objeto, valor) => valor !== undefined)
  clienteId?: string;

  @IsUUID("4")
  @ValidateIf((_objeto, valor) => valor !== undefined)
  abogadoId?: string;

  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsEnum(ESTADOS_CASO)
  @IsOptional()
  estado?: string;

  @IsEnum(ETAPAS_PROCESALES)
  @IsOptional()
  etapaProcesal?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  nurej?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  juzgado?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fechaProximoVencimiento?: string;
}

export class UpdateEstadoCasoDto {
  @IsEnum(ESTADOS_CASO, { message: "Estado de caso inválido" })
  @IsNotEmpty()
  estado: string;

  @IsEnum(ETAPAS_PROCESALES)
  @IsOptional()
  etapaProcesal?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  nota?: string;
}

export class CreateActuacionDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(50)
  @IsIn(TIPOS_ACTUACION_MANUAL, { message: "Tipo de actuación no permitido" })
  tipo: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  titulo: string;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  descripcion?: string;

  @IsEnum(AMBITOS_ACTUACION, { message: "El ámbito debe ser juzgado o despacho" })
  @IsOptional()
  ambito?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "fecha debe tener formato YYYY-MM-DD" })
  fecha?: string;
}

export class AvanzarEtapaDto {
  @IsString()
  @IsNotEmpty({ message: "La etapa es requerida" })
  @IsIn(ETAPAS_PROCESALES, { message: "Etapa procesal inválida" })
  etapa: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "fecha debe tener formato YYYY-MM-DD" })
  fecha?: string;

  @IsString()
  @IsOptional()
  @MaxLength(1000)
  nota?: string;
}

export class ConsentimientoIaDto {
  /** true: el cliente autoriza usar IA en el caso; false: se retira la autorización. */
  @IsBoolean()
  otorgado: boolean;
}

export class FilterCasosDto {
  /** Con `pagina` (desde 1) el listado sale por partes y el total va en la cabecera `X-Total-Count`. */
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  pagina?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_POR_PAGINA)
  porPagina?: number;

  /** `true`: sin los casos archivados. */
  @IsOptional()
  @IsIn(["true"])
  sinArchivados?: string;

  @IsOptional()
  @IsEnum(ESTADOS_CASO)
  estado?: string;

  @IsOptional()
  @IsUUID("4")
  abogadoId?: string;

  @IsOptional()
  @IsUUID("4")
  clienteId?: string;

  @IsOptional()
  @IsString()
  busqueda?: string;

  /** `vencimiento`: primero los de vencimiento más próximo (los que no tienen, al final). Por defecto, los más nuevos. */
  @IsOptional()
  @IsIn(["vencimiento"])
  orden?: "vencimiento";
}
