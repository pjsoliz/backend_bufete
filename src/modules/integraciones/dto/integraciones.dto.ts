import {
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
} from "class-validator";

export class VerificarClienteAgenteDto {
  @IsString()
  @IsNotEmpty()
  user_id_plataforma: string;

  @IsString()
  @IsNotEmpty()
  plataforma: string;
}

export class CrearCitaAgenteDto {
  @IsString()
  @IsNotEmpty()
  user_id_plataforma: string;

  @IsString()
  @IsNotEmpty()
  plataforma: string;

  @IsString()
  @IsNotEmpty()
  nombre_completo: string;

  @IsString()
  @IsNotEmpty()
  telefono: string;

  @IsString()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  abogado_nombre?: string;

  @IsString()
  @IsNotEmpty()
  especialidad: string;

  @IsString()
  @IsNotEmpty()
  descripcion: string;

  @IsEnum(["alta", "media", "baja"])
  urgencia: "alta" | "media" | "baja";

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fecha: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)
  hora: string;
}

export class ConsultarDisponibilidadDto {
  @IsString()
  @IsNotEmpty()
  especialidad: string;

  @IsEnum(["alta", "media", "baja"])
  urgencia: string;

  @IsString()
  @IsOptional()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fecha_deseada?: string;
}

export class ConsultarDisponibilidadRealDto {
  @IsString()
  @IsNotEmpty()
  abogado_nombre: string;

  @IsString()
  @IsNotEmpty()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  fecha: string;
}
