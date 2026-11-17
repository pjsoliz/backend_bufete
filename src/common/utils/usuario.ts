import { Usuario } from "../../entities/usuario.entity";

/** Usuario tal como se devuelve al cliente: nunca incluye la contraseña. */
export type UsuarioPublico = Omit<Usuario, "password">;

export function sinPassword(usuario: Usuario): UsuarioPublico {
  const { password: _password, ...publico } = usuario;
  return publico;
}
