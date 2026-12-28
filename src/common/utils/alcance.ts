import { ForbiddenException } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";

/**
 * Id del abogado cuyos datos puede ver y modificar el usuario autenticado. Siempre hay uno: no existe un alcance «sin
 * filtro», así que ninguna consulta de expedientes puede devolver los de todos.
 */
export type Alcance = string;

/** El administrador de la plataforma gestiona cuentas, no expedientes: aquí recibe 403 aunque una ruta olvide `@Roles`. */
export function alcanceDe(user: AuthUser): Alcance {
  if (user.rol !== "abogado") {
    throw new ForbiddenException("Los expedientes solo los puede ver el abogado que los lleva");
  }
  if (!user.abogadoId) {
    throw new ForbiddenException(
      "Tu usuario no está vinculado a un abogado. Pide al administrador que lo vincule.",
    );
  }
  return user.abogadoId;
}
