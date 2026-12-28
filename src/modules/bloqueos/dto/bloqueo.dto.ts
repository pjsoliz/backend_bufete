import { IsBoolean, IsOptional, IsString, IsUUID, Matches, MaxLength } from "class-validator";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const HORA = /^([01]\d|2[0-3]):([0-5]\d)$/;

export class FilterBloqueosDto {
  @IsString()
  @Matches(FECHA, { message: "desde debe estar en formato YYYY-MM-DD" })
  desde: string;

  @IsString()
  @Matches(FECHA, { message: "hasta debe estar en formato YYYY-MM-DD" })
  hasta: string;

  /** Se acepta por compatibilidad: siempre es el abogado autenticado. */
  @IsOptional()
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  abogadoId?: string;
}

export class CreateBloqueoDto {
  @IsString()
  @Matches(FECHA, { message: "fechaInicio debe estar en formato YYYY-MM-DD" })
  fechaInicio: string;

  @IsString()
  @Matches(FECHA, { message: "fechaFin debe estar en formato YYYY-MM-DD" })
  fechaFin: string;

  @IsOptional()
  @IsString()
  @Matches(HORA, { message: "horaInicio debe estar en formato HH:mm" })
  horaInicio?: string;

  @IsOptional()
  @IsString()
  @Matches(HORA, { message: "horaFin debe estar en formato HH:mm" })
  horaFin?: string;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: "El motivo no puede superar 120 caracteres" })
  motivo?: string;

  /** Se acepta por compatibilidad: siempre es el abogado autenticado. */
  @IsOptional()
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  abogadoId?: string;

  /** Crea el bloqueo aunque haya citas pendientes o confirmadas en ese horario (las citas no se tocan). */
  @IsOptional()
  @IsBoolean()
  forzar?: boolean;
}

export interface BloqueoRespuesta {
  id: string;
  abogadoId: string;
  fechaInicio: string;
  fechaFin: string;
  horaInicio: string | null;
  horaFin: string | null;
  todoElDia: boolean;
  motivo: string | null;
  createdAt: Date;
}
