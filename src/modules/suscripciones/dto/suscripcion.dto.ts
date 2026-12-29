import { Type } from "class-transformer";
import { IsBoolean, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, MinLength } from "class-validator";
import { METODOS_PAGO, MetodoPago } from "../suscripciones.types";

const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const PRECIO_MAXIMO = 99_999.99;
const TOKENS_MAXIMO = 1_000_000_000;

export class CrearPlanDto {
  @IsString()
  @MinLength(2, { message: "El nombre debe tener al menos 2 caracteres" })
  @MaxLength(60, { message: "El nombre no puede superar 60 caracteres" })
  nombre: string;

  /** Bolivianos por mes. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "El precio debe ser un número con dos decimales como máximo" })
  @Min(0)
  @Max(PRECIO_MAXIMO)
  precioMensual: number;

  /** Tokens de IA incluidos cada mes. */
  @Type(() => Number)
  @IsInt({ message: "El cupo de IA debe ser un número entero" })
  @Min(0)
  @Max(TOKENS_MAXIMO)
  tokensMes: number;
}

export class ActualizarPlanDto {
  @IsOptional()
  @IsString()
  @MinLength(2, { message: "El nombre debe tener al menos 2 caracteres" })
  @MaxLength(60, { message: "El nombre no puede superar 60 caracteres" })
  nombre?: string;

  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "El precio debe ser un número con dos decimales como máximo" })
  @Min(0)
  @Max(PRECIO_MAXIMO)
  precioMensual?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt({ message: "El cupo de IA debe ser un número entero" })
  @Min(0)
  @Max(TOKENS_MAXIMO)
  tokensMes?: number;

  /** Un plan inactivo no se ofrece a cuentas nuevas; las que ya lo tienen lo conservan. */
  @IsOptional()
  @IsBoolean()
  activo?: boolean;
}

/** Ajuste a mano: cortesía, cambio de plan o corrección de la fecha, sin registrar un pago. */
export class AjustarSuscripcionDto {
  @IsUUID("4", { message: "Elige un plan válido" })
  planId: string;

  /** Último día cubierto. */
  @IsString()
  @Matches(FECHA, { message: "venceEl debe estar en formato YYYY-MM-DD" })
  venceEl: string;

  @IsBoolean()
  enPrueba: boolean;
}

export class RegistrarPagoDto {
  @IsUUID("4", { message: "Elige un plan válido" })
  planId: string;

  @Type(() => Number)
  @IsInt({ message: "Los meses deben ser un número entero" })
  @Min(1)
  @Max(24)
  meses: number;

  /** Bolivianos cobrados en total. */
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 }, { message: "El monto debe ser un número con dos decimales como máximo" })
  @Min(0)
  @Max(PRECIO_MAXIMO)
  monto: number;

  @IsIn(METODOS_PAGO, { message: "La forma de pago no es válida" })
  metodo: MetodoPago;

  @IsOptional()
  @IsString()
  @MaxLength(120, { message: "La referencia no puede superar 120 caracteres" })
  referencia?: string;

  /** Día en que se recibió el dinero; por defecto, hoy. */
  @IsOptional()
  @IsString()
  @Matches(FECHA, { message: "pagadoEl debe estar en formato YYYY-MM-DD" })
  pagadoEl?: string;
}

export class AnularPagoDto {
  @IsString()
  @MinLength(3, { message: "Escribe el motivo" })
  @MaxLength(200, { message: "El motivo no puede superar 200 caracteres" })
  motivo: string;
}
