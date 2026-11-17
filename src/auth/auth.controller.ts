import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
} from "@nestjs/common";
import { UsuarioPublico } from "../common/utils/usuario";
import { Usuario } from "../entities/usuario.entity";
import { AuthUser } from "./auth.types";
import { AuthService } from "./auth.service";
import { CurrentUser, Public, Roles } from "./decorators/auth.decorators";
import {
  LoginDto,
  LoginResponseDto,
  RecuperarContrasenaDto,
  RegisterDto,
  RestablecerContrasenaDto,
} from "./dto/auth.dto";

@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Public()
  @Post("login")
  @HttpCode(HttpStatus.OK)
  login(@Body() dto: LoginDto): Promise<LoginResponseDto> {
    return this.authService.login(dto);
  }

  @Post("register")
  @Roles("admin")
  async register(
    @Body() dto: RegisterDto,
  ): Promise<{ message: string; usuario: UsuarioPublico }> {
    const usuario = await this.authService.register(dto);
    return { message: "Usuario registrado exitosamente", usuario };
  }

  @Get("profile")
  getProfile(@CurrentUser() user: AuthUser): Promise<Usuario> {
    return this.authService.getProfile(user.id);
  }

  @Post("logout")
  @HttpCode(HttpStatus.OK)
  logout(): { message: string } {
    // El token vive en el cliente: cerrar sesión es eliminarlo allí.
    return { message: "Logout exitoso" };
  }

  @Public()
  @Post("recuperar-contrasena")
  @HttpCode(HttpStatus.OK)
  async recuperarContrasena(
    @Body() dto: RecuperarContrasenaDto,
  ): Promise<{ message: string }> {
    await this.authService.recuperarContrasena(dto.email);
    return {
      message:
        "Si el correo existe, recibirás instrucciones para restablecer tu contraseña",
    };
  }

  @Public()
  @Post("restablecer-contrasena")
  @HttpCode(HttpStatus.OK)
  async restablecerContrasena(
    @Body() dto: RestablecerContrasenaDto,
  ): Promise<{ message: string }> {
    await this.authService.restablecerContrasena(
      dto.token,
      dto.nuevaContrasena,
    );
    return { message: "Contraseña restablecida exitosamente" };
  }
}
