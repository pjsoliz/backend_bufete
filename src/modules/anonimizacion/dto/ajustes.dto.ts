import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsOptional,
  Min,
  ValidateNested,
} from "class-validator";
import { CATEGORIAS, Categoria } from "../motor/tipos";

export const MAX_AJUSTES_POR_PETICION = 500;

export class AjusteAgregarDto {
  @IsInt()
  @Min(0)
  inicio: number;

  @IsInt()
  @Min(1)
  fin: number;

  @IsIn(CATEGORIAS)
  categoria: Categoria;
}

export class AjusteQuitarDto {
  @IsInt()
  @Min(0)
  inicio: number;

  @IsInt()
  @Min(1)
  fin: number;
}

/** Cambios del abogado sobre el documento; son incrementales (se suman a los ajustes anteriores). */
export class AjustesDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_AJUSTES_POR_PETICION)
  @ValidateNested({ each: true })
  @Type(() => AjusteAgregarDto)
  agregar?: AjusteAgregarDto[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_AJUSTES_POR_PETICION)
  @ValidateNested({ each: true })
  @Type(() => AjusteQuitarDto)
  quitar?: AjusteQuitarDto[];

  /**
   * Riesgos del escáner que el abogado descarta («no es dato»): posiciones sobre el TEXTO ANONIMIZADO actual; cada una
   * debe coincidir exactamente con un riesgo `NOMBRE_PROBABLE` o `NOMBRE_DICCIONARIO` actual.
   */
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_AJUSTES_POR_PETICION)
  @ValidateNested({ each: true })
  @Type(() => AjusteQuitarDto)
  descartarRiesgos?: AjusteQuitarDto[];
}

/** Lo único que la API expone de una anonimización: nunca el mapa de seudónimos ni el valor de los datos. */
export interface AnonimizacionDetalle {
  estado: "borrador" | "revisado";
  version: number;
  textoAnonimo: string;
  entidades: { inicio: number; fin: number; categoria: string; seudonimo: string }[];
  cobertura: Record<string, number>;
  revisadoPor: string | null;
  revisadoEn: Date | null;
  /** TRUE si se marcó como revisado solo, al subirlo, sin riesgos residuales (Fase 9). */
  automatica: boolean;
  /** Riesgo residual del texto anonimizado: posiciones en `textoAnonimo`, sin el valor. Vacío si no hay nada. */
  riesgos: RiesgoResidual[];
}

/** Un riesgo residual: categoría y posición UTF-16 (`fin` exclusivo) en el texto anonimizado. Nunca el valor. */
export interface RiesgoResidual {
  categoria: string;
  inicio: number;
  fin: number;
}
