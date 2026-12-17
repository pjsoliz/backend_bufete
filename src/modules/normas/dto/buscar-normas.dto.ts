import { ApiProperty } from "@nestjs/swagger";
import { IsString, MaxLength, MinLength } from "class-validator";

export class BuscarNormasDto {
  @ApiProperty({ minLength: 2, maxLength: 200, description: "Texto a buscar (admite comillas, OR y -exclusión)" })
  @IsString()
  @MinLength(2)
  @MaxLength(200)
  q: string;
}

/** Un artículo hallado. `extracto` es texto plano: las coincidencias van entre « y ». */
export interface ResultadoBusquedaNorma {
  id: string;
  normaId: string;
  norma: string;
  numeroNorma: string | null;
  articulo: string;
  epigrafe: string | null;
  extracto: string;
  fuente: string | null;
  vigente: boolean;
  ficticia: boolean;
}
