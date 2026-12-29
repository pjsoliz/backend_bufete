export const USO_DESAFIO = "dos_pasos";

/** Contenido del token JWT. */
export interface JwtPayload {
  sub: string;
  email: string;
  rol: string;
  /** Versión de sesión del usuario al emitir el token (si no coincide con la de la BD, el token ya no vale). */
  tv: number;
  /** Solo en el desafío de dos pasos: marca un token que no abre sesión. */
  uso?: typeof USO_DESAFIO;
}

/** Usuario autenticado que Passport deja disponible en cada petición. */
export interface AuthUser {
  id: string;
  email: string;
  nombreCompleto: string;
  rol: string;
  /** Abogado vinculado a la cuenta (null para el admin o si aún no se vinculó). */
  abogadoId: string | null;
}
