import {
  createParamDecorator,
  ExecutionContext,
  SetMetadata,
} from "@nestjs/common";
import { AuthUser } from "../auth.types";

export const IS_PUBLIC_KEY = "isPublic";
export const ROLES_KEY = "roles";

/** Marca una ruta como pública (no exige token). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);

/** Restringe una ruta o controlador a los roles indicados. */
export const Roles = (...roles: string[]) => SetMetadata(ROLES_KEY, roles);

/** Entrega el usuario autenticado de la petición. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthUser =>
    ctx.switchToHttp().getRequest().user,
);
