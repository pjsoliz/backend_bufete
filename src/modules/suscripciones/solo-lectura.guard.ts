import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import { Request } from "express";
import { AuthUser } from "../../auth/auth.types";
import { PERMITIDO_EN_LECTURA } from "../../common/decorators/permitido-en-lectura";
import { SuscripcionesService } from "./suscripciones.service";

const METODOS_DE_LECTURA = ["GET", "HEAD", "OPTIONS"];

/**
 * Pasada la gracia, el abogado consulta y descarga lo suyo, pero no crea ni modifica nada. Es global a propósito: una
 * ruta nueva queda cubierta sin que nadie se acuerde de protegerla.
 */
@Injectable()
export class SoloLecturaGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly suscripciones: SuscripcionesService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    if (METODOS_DE_LECTURA.includes(req.method) || req.user?.rol !== "abogado") return true;
    if (this.reflector.getAllAndOverride<boolean>(PERMITIDO_EN_LECTURA, [context.getHandler(), context.getClass()])) return true;
    if (!(await this.suscripciones.enSoloLectura(req.user.id))) return true;
    throw new ForbiddenException({
      statusCode: 403,
      error: "Forbidden",
      codigo: "suscripcion_solo_lectura",
      message: "Tu suscripción venció y la cuenta está en solo lectura: puedes consultar y exportar tus datos, pero no cambiarlos.",
    });
  }
}
