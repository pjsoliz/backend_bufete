import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from "class-validator";
import { PRIORIDADES_CASO } from "../../casos/dto/caso.dto";
import { DocumentoResumen } from "../../documentos/dto/documento.dto";
import { Duplicado } from "../duplicados";

export class CrearAdmisionDto {
  /** Obligatorio para el admin; para un abogado se toma del token. */
  @ApiPropertyOptional()
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  @IsOptional()
  abogadoId?: string;
}

export class PropuestaQueryDto {
  /** Índice (desde 0) de la parte de `partes` que es el cliente. */
  @ApiPropertyOptional({ minimum: 0, maximum: 19 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(19)
  @Type(() => Number)
  parte?: number;
}

export class ClienteNuevoDto {
  @IsString()
  @IsNotEmpty({ message: "El nombre completo es requerido" })
  @MaxLength(255)
  nombreCompleto: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  telefono?: string;

  @IsEmail({}, { message: "El email debe ser válido" })
  @IsOptional()
  @MaxLength(255)
  email?: string;
}

/** Exactamente uno de los dos: `id` (cliente existente del mismo abogado) o `nuevo`. */
export class ClienteConfirmarDto {
  @IsUUID("4")
  @IsOptional()
  id?: string;

  @ValidateNested()
  @Type(() => ClienteNuevoDto)
  @IsOptional()
  nuevo?: ClienteNuevoDto;
}

export class CasoConfirmarDto {
  @IsString()
  @IsNotEmpty({ message: "El título del caso es requerido" })
  @MaxLength(255)
  titulo: string;

  @IsString()
  @IsOptional()
  @MaxLength(10000)
  descripcion?: string;

  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsUUID("4")
  @IsOptional()
  tipoCasoId?: string;

  @IsEnum(PRIORIDADES_CASO)
  @IsOptional()
  prioridad?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  juzgado?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  nurej?: string;
}

export class ConfirmarAdmisionDto {
  @ValidateNested()
  @Type(() => ClienteConfirmarDto)
  @IsNotEmpty()
  cliente: ClienteConfirmarDto;

  @ValidateNested()
  @Type(() => CasoConfirmarDto)
  @IsNotEmpty()
  caso: CasoConfirmarDto;
}

/* ---------------- Respuestas ---------------- */

export type EstadoAnonimizacionAdmision =
  | "sin_documentos"
  | "sin_anonimizar"
  | "borrador"
  | "revisado";

/** Resumen de una tarea del agente (sin resultado: la propuesta se pide a `/propuesta`). */
export interface TareaAdmisionResumen {
  id: string;
  estado: "en_cola" | "procesando" | "completada" | "fallida";
  errorCodigo: string | null;
  promptVersion: string;
  documentoIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdmisionCreada {
  id: string;
  codigoProvisional: string;
  createdAt: Date;
}

export interface AdmisionListada {
  id: string;
  codigoProvisional: string;
  abogadoId: string;
  createdAt: Date;
  numeroDocumentos: number;
  estadoAnonimizacion: EstadoAnonimizacionAdmision;
  ultimaTarea: Pick<TareaAdmisionResumen, "id" | "estado" | "errorCodigo"> | null;
}

export interface AdmisionDetalle {
  id: string;
  codigoProvisional: string;
  abogadoId: string;
  createdAt: Date;
  documentos: DocumentoResumen[];
  estadoAnonimizacion: EstadoAnonimizacionAdmision;
  ultimaTarea: TareaAdmisionResumen | null;
}

export interface ParteReal {
  rol: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
}

export interface PropuestaAdmision {
  partes: ParteReal[];
  /** Índice de `partes` que se propone como cliente (null si no hay partes). */
  parteCliente: number | null;
  cliente: { nombreCompleto: string; telefono: string | null; email: string | null };
  caso: {
    titulo: string;
    descripcion: string;
    tipoProceso: string;
    areaDerechoId: string | null;
    tipoCasoId: string | null;
    juzgado: string | null;
    nurej: string | null;
    prioridad: string;
  };
  hechos: string[];
  fechasClave: { fecha: string; descripcion: string }[];
  hijos: { cantidad: number | null; edades: string[] };
  bienes: string[];
  camposFaltantes: string[];
  confianza: { tipoProceso: number; partes: number; hechos: number };
  advertencias: string[];
  duplicados: Duplicado[];
}
