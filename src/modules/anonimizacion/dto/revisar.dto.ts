import { IsInt, IsOptional, Min } from "class-validator";

/** Cuerpo opcional de `POST /revisar`: la versión que el abogado tiene abierta. */
export class RevisarDto {
  /** Si viene y no coincide con la versión actual del documento, la revisión se rechaza (409). */
  @IsOptional()
  @IsInt()
  @Min(1)
  version?: number;
}
