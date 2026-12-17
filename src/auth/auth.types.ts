/** Contenido del token JWT. */
export interface JwtPayload {
  sub: string;
  email: string;
  rol: string;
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
