import { Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { InjectRepository } from "@nestjs/typeorm";
import { ExtractJwt, Strategy } from "passport-jwt";
import { Repository } from "typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { Usuario } from "../../entities/usuario.entity";
import { AuthUser, JwtPayload } from "../auth.types";

/** Cada cuánto se refresca "último acceso" como máximo (evita escribir en la BD en cada petición). */
const INTERVALO_ULTIMO_ACCESO_MS = 5 * 60 * 1000;

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(
    configService: ConfigService,
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: configService.get<string>("JWT_SECRET"),
    });
  }

  async validate(payload: JwtPayload): Promise<AuthUser> {
    // El desafío de dos pasos va firmado con la misma clave, pero no es una sesión.
    if (payload.uso) throw new UnauthorizedException("Usuario no autorizado");

    const usuario = await this.usuarioRepository.findOne({
      where: { id: payload.sub, activo: true },
    });
    if (!usuario) {
      throw new UnauthorizedException("Usuario no autorizado");
    }

    // Cambiar la contraseña sube la versión de sesión: los tokens emitidos antes dejan de valer.
    if ((payload.tv ?? 0) !== (usuario.tokenVersion ?? 0)) {
      throw new UnauthorizedException("Sesión caducada. Inicia sesión de nuevo.");
    }

    const ultimoAcceso = usuario.ultimoAcceso?.getTime() ?? 0;
    if (Date.now() - ultimoAcceso > INTERVALO_ULTIMO_ACCESO_MS) {
      await this.usuarioRepository.update(usuario.id, {
        ultimoAcceso: new Date(),
      });
    }

    const abogado = await this.abogadoRepository.findOne({
      // Una ficha desactivada deja de dar acceso a sus datos
      where: { usuarioId: usuario.id, activo: true },
      select: ["id"],
    });

    return {
      id: usuario.id,
      email: usuario.email,
      nombreCompleto: usuario.nombreCompleto,
      rol: usuario.rol,
      abogadoId: abogado?.id ?? null,
    };
  }
}
