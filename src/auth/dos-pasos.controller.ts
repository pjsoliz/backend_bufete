import { Body, Controller, Get, HttpCode, Post, UseInterceptors } from "@nestjs/common";
import { Throttle } from "@nestjs/throttler";
import { NoStoreInterceptor } from "../common/interceptors/no-store.interceptor";
import { AuthService } from "./auth.service";
import { AuthUser } from "./auth.types";
import { CurrentUser, Roles } from "./decorators/auth.decorators";
import { DosPasosService, EstadoDosPasos } from "./dos-pasos.service";
import { CodigoDto, ConfirmarIdentidadDto, DesactivarDosPasosDto } from "./dto/auth.dto";

const ESTRICTO = { default: { limit: 5, ttl: 60_000 } };

/** Verificación en dos pasos de la cuenta de administrador, que da acceso a todas las demás. */
@Controller("auth/dos-pasos")
@Roles("admin")
@UseInterceptors(NoStoreInterceptor)
export class DosPasosController {
  constructor(
    private readonly auth: AuthService,
    private readonly dosPasos: DosPasosService,
  ) {}

  @Get()
  estado(@CurrentUser() user: AuthUser): Promise<EstadoDosPasos> {
    return this.dosPasos.estado(user.id);
  }

  @Post("iniciar")
  @HttpCode(200)
  @Throttle(ESTRICTO)
  async iniciar(@Body() dto: ConfirmarIdentidadDto, @CurrentUser() user: AuthUser): Promise<{ secreto: string; qr: string }> {
    await this.auth.comprobarContrasena(user.id, dto.contrasena);
    return this.dosPasos.iniciar(user.id, user.email);
  }

  /** Cierra las demás sesiones, que se abrieron sin el segundo paso, y renueva la actual. */
  @Post("activar")
  @HttpCode(200)
  @Throttle(ESTRICTO)
  async activar(@Body() dto: CodigoDto, @CurrentUser() user: AuthUser): Promise<{ codigosRespaldo: string[]; access_token: string }> {
    const codigosRespaldo = await this.dosPasos.activar(user.id, dto.codigo);
    return { codigosRespaldo, access_token: await this.auth.renovarSesion(user.id) };
  }

  @Post("desactivar")
  @HttpCode(204)
  @Throttle(ESTRICTO)
  async desactivar(@Body() dto: DesactivarDosPasosDto, @CurrentUser() user: AuthUser): Promise<void> {
    await this.auth.comprobarContrasena(user.id, dto.contrasena);
    await this.dosPasos.desactivar(user.id, dto.codigo);
    await this.auth.avisarCuenta(user.id, "Verificación en dos pasos desactivada", "Se desactivó la verificación en dos pasos de tu cuenta.");
  }
}
