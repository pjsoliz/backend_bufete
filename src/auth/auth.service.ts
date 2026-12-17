import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectRepository } from "@nestjs/typeorm";
import * as bcrypt from "bcrypt";
import { createHash, randomBytes } from "crypto";
import { Repository } from "typeorm";
import { hashPassword } from "../common/utils/password";
import { sinPassword, UsuarioPublico } from "../common/utils/usuario";
import { Usuario } from "../entities/usuario.entity";
import { JwtPayload } from "./auth.types";
import { LoginDto, LoginResponseDto, RegisterDto } from "./dto/auth.dto";

const VIGENCIA_TOKEN_RECUPERACION_MS = 60 * 60 * 1000;

/** El token de recuperación se guarda con SHA-256: así se puede buscar directamente en la BD. */
const hashToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
    private readonly jwtService: JwtService,
  ) {}

  async login({ email, password }: LoginDto): Promise<LoginResponseDto> {
    const usuario = await this.usuarioRepository.findOne({ where: { email } });
    if (!usuario) {
      throw new UnauthorizedException("Credenciales inválidas");
    }
    if (!usuario.activo) {
      throw new UnauthorizedException("Usuario inactivo");
    }
    if (!(await bcrypt.compare(password, usuario.password))) {
      throw new UnauthorizedException("Credenciales inválidas");
    }

    await this.usuarioRepository.update(usuario.id, {
      ultimoAcceso: new Date(),
    });

    const payload: JwtPayload = {
      sub: usuario.id,
      email: usuario.email,
      rol: usuario.rol,
    };
    return {
      access_token: this.jwtService.sign(payload),
      user: {
        id: usuario.id,
        nombreCompleto: usuario.nombreCompleto,
        email: usuario.email,
        rol: usuario.rol,
      },
    };
  }

  async register(dto: RegisterDto): Promise<UsuarioPublico> {
    const existente = await this.usuarioRepository.findOne({
      where: { email: dto.email },
    });
    if (existente) {
      throw new ConflictException("El email ya está registrado");
    }

    const usuario = this.usuarioRepository.create({
      nombreCompleto: dto.nombreCompleto,
      email: dto.email,
      password: await hashPassword(dto.password),
      rol: dto.rol || "abogado",
      activo: dto.activo ?? true,
    });
    return sinPassword(await this.usuarioRepository.save(usuario));
  }

  async getProfile(userId: string): Promise<Usuario> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: userId },
      select: [
        "id",
        "nombreCompleto",
        "email",
        "rol",
        "activo",
        "ultimoAcceso",
      ],
    });
    if (!usuario) {
      throw new BadRequestException("Usuario no encontrado");
    }
    return usuario;
  }

  async recuperarContrasena(email: string): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({ where: { email } });

    // Por seguridad no se revela si el email existe.
    if (!usuario) {
      this.logger.warn("Intento de recuperación con un email no registrado");
      return;
    }

    const token = randomBytes(32).toString("hex");
    const expira = new Date(Date.now() + VIGENCIA_TOKEN_RECUPERACION_MS);
    await this.usuarioRepository.update(usuario.id, {
      resetPasswordToken: hashToken(token),
      resetPasswordExpires: expira,
    });

    this.logger.log(
      `Recuperación de contraseña solicitada por el usuario ${usuario.id}`,
    );
    // TODO: enviar el enlace por correo. Hasta entonces, SOLO en development/test, se muestra
    // el enlace en el log para poder probar el flujo; en producción nunca se registra.
    // Solo con NODE_ENV explícito en development/test: sin definir (o cualquier otro valor) el enlace no se registra.
    if (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") {
      this.logger.log(
        `[SOLO DESARROLLO, no se registra en producción] enlace de recuperación del usuario ${usuario.id}: ` +
          `http://localhost:4200/auth/restablecer-contrasena?token=${token}`,
      );
    }
  }

  async restablecerContrasena(
    token: string,
    nuevaContrasena: string,
  ): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({
      where: { resetPasswordToken: hashToken(token), activo: true },
    });
    if (
      !usuario ||
      !usuario.resetPasswordExpires ||
      usuario.resetPasswordExpires <= new Date()
    ) {
      throw new BadRequestException("Token inválido o expirado");
    }

    await this.usuarioRepository.update(usuario.id, {
      password: await hashPassword(nuevaContrasena),
      resetPasswordToken: null,
      resetPasswordExpires: null,
    });
    this.logger.log(`Contraseña restablecida para el usuario ${usuario.id}`);
  }
}
