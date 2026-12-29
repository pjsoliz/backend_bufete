import { Matches } from "class-validator";

export class AceptarLegalDto {
  @Matches(/^[0-9a-f]{64}$/, { message: "La huella no es válida" })
  huella: string;
}
