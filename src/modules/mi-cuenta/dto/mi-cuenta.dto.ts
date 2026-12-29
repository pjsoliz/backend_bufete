import { Equals, IsString, MaxLength, MinLength } from "class-validator";

export const PALABRA_BORRADO = "BORRAR";

export class ConfirmarContrasenaDto {
  @IsString()
  @MinLength(1, { message: "Escribe tu contraseña" })
  @MaxLength(200)
  contrasena: string;
}

export class BorrarDatosDto extends ConfirmarContrasenaDto {
  /** Evita un borrado por un clic: hay que escribir la palabra. */
  @Equals(PALABRA_BORRADO, { message: `Escribe ${PALABRA_BORRADO} para confirmar` })
  confirmacion: string;
}
