import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { timingSafeEqual } from "crypto";

@Injectable()
export class N8nWebhookGuard implements CanActivate {
  constructor(private readonly configService: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const secretConfigurado =
      this.configService.get<string>("N8N_WEBHOOK_SECRET");

    // Si no hay secreto configurado en el entorno, se permite para desarrollo local
    if (!secretConfigurado) {
      return true;
    }

    const request = context.switchToHttp().getRequest();
    const secretRecibido =
      request.headers["x-webhook-secret"] ||
      request.headers["x-n8n-webhook-secret"] ||
      request.headers["authorization"]?.replace("Bearer ", "");

    if (!secretRecibido) {
      throw new UnauthorizedException(
        "Se requiere x-webhook-secret para acceder a este recurso",
      );
    }

    const bufConfigurado = Buffer.from(secretConfigurado, "utf8");
    const bufRecibido = Buffer.from(String(secretRecibido), "utf8");

    if (
      bufConfigurado.length !== bufRecibido.length ||
      !timingSafeEqual(bufConfigurado, bufRecibido)
    ) {
      throw new UnauthorizedException("Webhook secret inválido");
    }

    return true;
  }
}
