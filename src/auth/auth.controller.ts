import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Put,
} from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { Usuario } from "../entities/usuario.entity";
import { AuthUser } from "./auth.types";
import { AuthService } from "./auth.service";
import { PermitidoEnLectura } from "../common/decorators/permitido-en-lectura";
import { CurrentUser, Public } from "./decorators/auth.decorators";
import {
  ActualizarPerfilDto,
  CambiarContrasenaDto,
  DefinirContrasenaDto,
  DesafioDosPasosDto,
  LoginCodigoDto,
  RecuperarContrasenaDto,
  LoginDto,
  LoginResponseDto,
} from "./dto/auth.dto";

/** Rutas con las que se pueden adivinar contraseñas: 5 intentos por minuto. */
const ESTRICTO = { default: { limit: 5, ttl: 60_000 } };

/**
 * El login se cuenta por IP + correo: una oficina que comparte IP no se bloquea entera porque alguien escriba mal su
 * contraseña, y quien prueba claves contra una cuenta se frena igual.
 */
const ESTRICTO_POR_CORREO = {
  default: {
    ...ESTRICTO.default,
    getTracker: (req: Record<string, any>): string => {
      const correo = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
      return `${req.ip}|${correo}`;
    },
  },
};

@Controller("auth")
@PermitidoEnLectura()
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Throttle(ESTRICTO_POR_CORREO)
  @Post("login")
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto): Promise<LoginResponseDto | DesafioDosPasosDto> {
    return this.authService.login(dto);
  }

  /** Segundo paso del acceso: el código de la app o uno de respaldo. */
  @Public()
  @Throttle(ESTRICTO)
  @Post("login/codigo")
  @HttpCode(HttpStatus.OK)
  loginConCodigo(@Body() dto: LoginCodigoDto): Promise<LoginResponseDto> {
    return this.authService.loginConCodigo(dto);
  }

  /** ¿Puede la pantalla de acceso ofrecer la recuperación por correo? */
  @Public()
  @Get("opciones")
  opciones(): { recuperarPorCorreo: boolean } {
    return { recuperarPorCorreo: this.authService.recuperarPorCorreo };
  }

  /** Siempre 204 y sin esperar al envío: ni la respuesta ni su tiempo dicen si el correo tiene cuenta. */
  @Public()
  @Throttle(ESTRICTO)
  @Post("recuperar")
  @HttpCode(HttpStatus.NO_CONTENT)
  recuperar(@Body() dto: RecuperarContrasenaDto): void {
    this.authService.pedirRecuperacion(dto.email);
  }

  @Get("profile")
  getProfile(@CurrentUser() user: AuthUser): Promise<Usuario> {
    return this.authService.getProfile(user.id);
  }

  /** Cambia el nombre y/o el correo de la cuenta propia (usuario del token). */
  @Put("perfil")
  actualizarPerfil(
    @CurrentUser() user: AuthUser,
    @Body() dto: ActualizarPerfilDto,
  ): Promise<Usuario> {
    return this.authService.actualizarPerfil(user.id, dto);
  }

  /** Cambia la contraseña propia. Cierra todas las sesiones: hay que iniciar sesión de nuevo. */
  @Put("contrasena")
  @Throttle(ESTRICTO)
  @HttpCode(HttpStatus.NO_CONTENT)
  cambiarContrasena(
    @CurrentUser() user: AuthUser,
    @Body() dto: CambiarContrasenaDto,
  ): Promise<void> {
    return this.authService.cambiarContrasena(user.id, dto);
  }

  /** Define la contraseña con el enlace de un solo uso. Cierra las sesiones que hubiera abiertas. */
  @Public()
  @Post("definir-contrasena")
  @Throttle(ESTRICTO)
  @HttpCode(HttpStatus.NO_CONTENT)
  definirContrasena(@Body() dto: DefinirContrasenaDto): Promise<void> {
    return this.authService.definirContrasena(dto);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  logout(): { message: string } {
    // El token vive en el cliente: cerrar sesión es eliminarlo allí.
    return { message: "Logout exitoso" };
  }
}
