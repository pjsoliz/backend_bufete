import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
} from "class-validator";

export class CreateClienteDto {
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
  email?: string;

  @IsEnum(["telegram", "whatsapp", "panel_web"], {
    message: "La plataforma debe ser: telegram, whatsapp o panel_web",
  })
  @IsOptional()
  plataforma?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  userIdPlataforma?: string;

  /** Solo lo usa el admin; para un abogado se toma del token. */
  @IsUUID("4")
  @IsOptional()
  abogadoId?: string;
}

export class UpdateClienteDto {
  @IsString()
  @IsOptional()
  @MaxLength(255)
  nombreCompleto?: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  telefono?: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsEnum(["telegram", "whatsapp", "panel_web"])
  @IsOptional()
  plataforma?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  userIdPlataforma?: string;

  /** Reasignar el abogado responsable (solo admin). */
  @IsUUID("4")
  @IsOptional()
  abogadoId?: string;
}
