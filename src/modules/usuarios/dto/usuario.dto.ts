import {
  IsBoolean,
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

export class CreateUsuarioDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(255)
  nombreCompleto: string;

  @IsEmail()
  @IsNotEmpty()
  email: string;

  @IsString()
  @IsNotEmpty()
  @MinLength(10, { message: "La contraseña debe tener al menos 10 caracteres" })
  password: string;

  @IsEnum(["admin", "abogado"])
  @IsOptional()
  rol?: string;

  @IsBoolean()
  @IsOptional()
  activo?: boolean;
}

export class UpdateUsuarioDto {
  @IsString()
  @IsOptional()
  @MaxLength(255)
  nombreCompleto?: string;

  @IsEmail()
  @IsOptional()
  email?: string;

  @IsString()
  @IsOptional()
  @MinLength(10, { message: "La contraseña debe tener al menos 10 caracteres" })
  password?: string;

  @IsEnum(["admin", "abogado"])
  @IsOptional()
  rol?: string;

  @IsBoolean()
  @IsOptional()
  activo?: boolean;
}
