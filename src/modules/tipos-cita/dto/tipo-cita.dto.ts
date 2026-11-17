import {
  IsBoolean,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from "class-validator";

export class CreateTipoCitaDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  nombre: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsInt()
  @IsOptional()
  @Min(1)
  duracionEstimadaMinutos?: number;

  @IsBoolean()
  @IsOptional()
  activo?: boolean;
}

export class UpdateTipoCitaDto {
  @IsString()
  @IsOptional()
  @MaxLength(100)
  nombre?: string;

  @IsString()
  @IsOptional()
  descripcion?: string;

  @IsInt()
  @IsOptional()
  @Min(1)
  duracionEstimadaMinutos?: number;

  @IsBoolean()
  @IsOptional()
  activo?: boolean;
}
