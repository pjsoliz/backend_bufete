import {
  IsNotEmpty,
  IsUUID,
  IsString,
  IsEnum,
  IsOptional,
  ValidateIf,
  Matches,
} from "class-validator";
import { ESTADOS_CITA, URGENCIAS, ORIGENES_CITA } from "../citas.constants";

export class CreateCitaDto {
  @IsUUID("4", { message: "El ID del cliente debe ser un UUID válido" })
  @IsNotEmpty({ message: "El cliente es requerido" })
  clienteId: string;

  /** Obligatorio para el admin; para un abogado se toma del token. */
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  @IsOptional()
  abogadoId?: string;

  @IsUUID("4", { message: "El ID del área de derecho debe ser un UUID válido" })
  @IsNotEmpty({ message: "El área de derecho es requerida" })
  areaDerechoId: string;

  @IsUUID("4", { message: "El ID del tipo de caso debe ser un UUID válido" })
  @IsNotEmpty({ message: "El tipo de caso es requerido" })
  tipoCasoId: string;

  @IsUUID("4", { message: "El ID del tipo de cita debe ser un UUID válido" })
  @IsOptional()
  tipoCitaId?: string;

  @IsUUID("4", { message: "El ID de la oficina debe ser un UUID válido" })
  @IsOptional()
  oficinaId?: string;

  @IsString({ message: "La fecha debe ser un string" })
  @IsNotEmpty({ message: "La fecha es requerida" })
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "La fecha debe estar en formato YYYY-MM-DD",
  })
  fecha: string;

  @IsString()
  @IsNotEmpty({ message: "La hora es requerida" })
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, {
    message: "La hora debe estar en formato HH:MM",
  })
  hora: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsString()
  @IsOptional()
  notasAdicionales?: string;

  @IsEnum(URGENCIAS, { message: "La urgencia debe ser: alta, media o baja" })
  @IsOptional()
  urgencia?: string;

  @IsEnum(ORIGENES_CITA, {
    message: "El origen debe ser: chatbot, panel_web o presencial",
  })
  @IsOptional()
  origen?: string;

  @IsString()
  @IsOptional()
  telefonoContacto?: string;

  @IsUUID("4")
  @IsOptional()
  creadoPorUsuarioId?: string;

  /** Caso al que se liga la cita: del mismo abogado y del mismo cliente (400 si no coincide; 404 si es ajeno). */
  @IsUUID("4", { message: "El ID del caso debe ser un UUID válido" })
  @IsOptional()
  casoId?: string;
}

export class UpdateCitaDto {
  @IsUUID("4")
  @ValidateIf((_objeto, valor) => valor !== undefined)
  abogadoId?: string;

  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsUUID("4")
  @IsOptional()
  tipoCasoId?: string;

  @IsUUID("4")
  @IsOptional()
  tipoCitaId?: string;

  @IsUUID("4")
  @IsOptional()
  oficinaId?: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, {
    message: "La fecha debe estar en formato YYYY-MM-DD",
  })
  fecha?: string;

  @IsString()
  @IsOptional()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  hora?: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsString()
  @IsOptional()
  notasAdicionales?: string;

  @IsEnum(URGENCIAS)
  @IsOptional()
  urgencia?: string;

  @IsString()
  @IsOptional()
  telefonoContacto?: string;

  /** Liga la cita a un caso del mismo abogado y cliente; `null` la desliga. */
  @IsUUID("4", { message: "El ID del caso debe ser un UUID válido" })
  @IsOptional()
  casoId?: string | null;
}

export class UpdateEstadoCitaDto {
  @IsEnum(ESTADOS_CITA, {
    message:
      "El estado debe ser: pendiente, confirmada, completada, cancelada o no_asistio",
  })
  @IsNotEmpty({ message: "El estado es requerido" })
  estado: string;

  @IsString()
  @IsOptional()
  motivoCancelacion?: string;
}

export class FilterCitasDto {
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fechaInicio?: string;

  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fechaFin?: string;

  @IsOptional()
  @IsEnum(ESTADOS_CITA)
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

  @IsOptional()
  @IsEnum(ORIGENES_CITA)
  origen?: string;

  @IsOptional()
  @IsEnum(URGENCIAS)
  urgencia?: string;
}
