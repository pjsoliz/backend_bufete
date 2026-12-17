import { ApiProperty } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsUUID,
} from "class-validator";
import { NOMBRES_AGENTES } from "../agentes";

export class CrearTareaDto {
  @ApiProperty({ enum: NOMBRES_AGENTES })
  @IsIn(NOMBRES_AGENTES, { message: "El agente no existe" })
  agente: string;

  @ApiProperty({ type: [String], description: "Documentos revisados del caso" })
  // Los UUID se comparan sin distinguir mayúsculas: se pasan a minúsculas antes de validar la unicidad.
  @Transform(({ value }: { value: unknown }) =>
    Array.isArray(value) ? value.map((v: unknown) => (typeof v === "string" ? v.toLowerCase() : v)) : value,
  )
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique()
  @IsUUID("all", { each: true })
  documentoIds: string[];
}

/** Forma de la tarea que se devuelve al frontend. `resultado` ya viene rehidratado. */
export interface TareaIaVista {
  id: string;
  casoId: string;
  agente: string;
  documentoIds: string[];
  estado: "en_cola" | "procesando" | "completada" | "fallida";
  promptVersion: string;
  resultado: unknown;
  errorCodigo: string | null;
  /** Avisos para el abogado (p. ej. la IA mencionó datos que no estaban en el documento). Vacío si no hay. */
  advertencias: string[];
  createdAt: Date;
  updatedAt: Date;
}
