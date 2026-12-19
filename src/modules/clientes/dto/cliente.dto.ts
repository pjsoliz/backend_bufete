import { Transform } from "class-transformer";
import {
  IsEmail,
  IsEnum,
  IsNotEmpty,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from "class-validator";

export const EXTENSIONES_CI = ["LP", "CB", "SC", "OR", "PT", "CH", "TJ", "BE", "PD"] as const;
export const ESTADOS_CIVILES = ["soltero", "casado", "divorciado", "viudo", "union_libre"] as const;

/** Texto vacío o solo espacios = «sin dato» (null); si no, el texto recortado. */
const vacioANull = ({ value }: { value: unknown }): unknown =>
  typeof value === "string" ? (value.trim() === "" ? null : value.trim()) : value;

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

  /** Cédula de identidad (dato personal). */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @Matches(/^[0-9A-Za-z-]{3,20}$/, { message: "La CI solo admite letras, números y guion (3 a 20 caracteres)" })
  ci?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsIn(EXTENSIONES_CI, { message: "La extensión debe ser: LP, CB, SC, OR, PT, CH, TJ, BE o PD" })
  ciExtension?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(255)
  direccion?: string | null;

  /** `YYYY-MM-DD`; no puede ser futura. */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "La fecha de nacimiento debe estar en formato YYYY-MM-DD" })
  fechaNacimiento?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsIn(ESTADOS_CIVILES, { message: "El estado civil debe ser: soltero, casado, divorciado, viudo o union_libre" })
  estadoCivil?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(100)
  ocupacion?: string | null;

  /** Notas internas: solo las ve el abogado responsable (y el admin). */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(5000)
  notas?: string | null;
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

  /** Cédula de identidad (dato personal). */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @Matches(/^[0-9A-Za-z-]{3,20}$/, { message: "La CI solo admite letras, números y guion (3 a 20 caracteres)" })
  ci?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsIn(EXTENSIONES_CI, { message: "La extensión debe ser: LP, CB, SC, OR, PT, CH, TJ, BE o PD" })
  ciExtension?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(255)
  direccion?: string | null;

  /** `YYYY-MM-DD`; no puede ser futura. */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "La fecha de nacimiento debe estar en formato YYYY-MM-DD" })
  fechaNacimiento?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsIn(ESTADOS_CIVILES, { message: "El estado civil debe ser: soltero, casado, divorciado, viudo o union_libre" })
  estadoCivil?: string | null;

  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(100)
  ocupacion?: string | null;

  /** Notas internas: solo las ve el abogado responsable (y el admin). */
  @IsOptional()
  @Transform(vacioANull)
  @IsString()
  @MaxLength(5000)
  notas?: string | null;
}
