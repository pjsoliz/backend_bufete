import { ForbiddenException } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";

/**
 * Alcance de datos del usuario autenticado: `undefined` = sin filtro (admin);
 * en otro caso, el id del abogado cuyos datos puede ver y modificar.
 */
export type Alcance = string | undefined;

export function alcanceDe(user: AuthUser): Alcance {
  if (user.rol === "admin") return undefined;
  if (!user.abogadoId) {
    throw new ForbiddenException(
      "Tu usuario no está vinculado a un abogado. Pide al administrador que lo vincule.",
    );
  }
  return user.abogadoId;
}
