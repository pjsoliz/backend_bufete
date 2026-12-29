import {
  IsEmail,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from "class-validator";

/** Mínimo de caracteres de toda contraseña nueva (alta de usuario, cambio propio, restablecimiento). */
export const MIN_CONTRASENA = 10;

export class LoginDto {
  @IsEmail({}, { message: "El email debe ser válido" })
  @IsNotEmpty({ message: "El email es requerido" })
  email: string;

  /** Sin mínimo aquí: las cuentas antiguas pueden tener contraseñas cortas y deben poder entrar. */
  @IsString()
  @IsNotEmpty({ message: "La contraseña es requerida" })
  @MaxLength(200)
  password: string;
}

export class LoginResponseDto {
  access_token: string;
  user: {
    id: string;
    nombreCompleto: string;
    email: string;
    rol: string;
  };
}

/** Cambio de los datos propios (nombre y correo). */
export class ActualizarPerfilDto {
  @IsOptional()
  @IsString()
  @IsNotEmpty({ message: "El nombre no puede estar vacío" })
  @MaxLength(255)
  nombreCompleto?: string;

  @IsOptional()
  @IsEmail({}, { message: "El email debe ser válido" })
  @MaxLength(255)
  email?: string;

  /** Contraseña actual: obligatoria solo si cambia el email. */
  @IsOptional()
  @IsString()
  @MaxLength(200)
  actual?: string;
}

/** Cambio de la contraseña propia. */
export class CambiarContrasenaDto {
  @IsString()
  @IsNotEmpty({ message: "La contraseña actual es requerida" })
  @MaxLength(200)
  actual: string;

  @IsString()
  @IsNotEmpty({ message: "La contraseña nueva es requerida" })
  @MinLength(MIN_CONTRASENA, { message: `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres` })
  @MaxLength(200)
  nueva: string;
}

/** Definir la contraseña con el enlace de un solo uso que entrega el administrador. */
export class DefinirContrasenaDto {
  @IsString()
  @IsNotEmpty({ message: "El enlace no es válido" })
  @MaxLength(100)
  token: string;

  @IsString()
  @IsNotEmpty({ message: "La contraseña nueva es requerida" })
  @MinLength(MIN_CONTRASENA, { message: `La contraseña debe tener al menos ${MIN_CONTRASENA} caracteres` })
  @MaxLength(200)
  nueva: string;
}

/** Pedir por correo un enlace para crear otra contraseña. */
export class RecuperarContrasenaDto {
  @IsEmail({}, { message: "El email debe ser válido" })
  @MaxLength(255)
  email: string;
}

/** Con la verificación en dos pasos activa, la contraseña correcta no abre la sesión: falta el código. */
export class DesafioDosPasosDto {
  requiereCodigo: true;
  /** Prueba, durante 5 minutos, que la contraseña ya se comprobó. No sirve como sesión. */
  desafio: string;
}

/** Código de la app (6 dígitos) o de respaldo. */
export class CodigoDto {
  @IsString()
  @IsNotEmpty({ message: "Escribe el código" })
  @MaxLength(20)
  codigo: string;
}

export class LoginCodigoDto extends CodigoDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(1000)
  desafio: string;
}

export class ConfirmarIdentidadDto {
  @IsString()
  @IsNotEmpty({ message: "Escribe tu contraseña" })
  @MaxLength(200)
  contrasena: string;
}

export class DesactivarDosPasosDto extends CodigoDto {
  @IsString()
  @IsNotEmpty({ message: "Escribe tu contraseña" })
  @MaxLength(200)
  contrasena: string;
}
