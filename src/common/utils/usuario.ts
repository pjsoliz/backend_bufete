import { Usuario } from "../../entities/usuario.entity";

/** Usuario tal como se devuelve al cliente: nunca incluye la contraseña. */
export type UsuarioPublico = Omit<Usuario, "password" | "tokenVersion">;

export function sinPassword(usuario: Usuario): UsuarioPublico {
  const {
    password: _password,
    tokenVersion: _tokenVersion,
    ...publico
  } = usuario;
  return publico;
}
