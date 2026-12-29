import { pipeline } from "node:stream/promises";
import { Body, Controller, Get, HttpCode, Logger, Post, Res, UseInterceptors } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { Throttle } from "@nestjs/throttler";
import { Response } from "express";
import { AuthService } from "../../auth/auth.service";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { PermitidoEnLectura } from "../../common/decorators/permitido-en-lectura";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { alcanceDe } from "../../common/utils/alcance";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { SuscripcionesService } from "../suscripciones/suscripciones.service";
import { BorradoService } from "./borrado.service";
import { BorrarDatosDto, ConfirmarContrasenaDto } from "./dto/mi-cuenta.dto";
import { EventosCuentaService } from "./eventos-cuenta.service";
import { ExportacionService } from "./exportacion.service";
import { MiPago, MiSuscripcion, RecuentoDatos } from "./mi-cuenta.types";

/** Piden la contraseña: mismo límite que las demás rutas con las que se podría adivinar. */
const ESTRICTO = { default: { limit: 5, ttl: 60_000 } };

/** Lo que el abogado ve y hace con su propia cuenta. Sigue disponible con la suscripción vencida. */
@Controller("mi-cuenta")
@Roles("abogado")
@PermitidoEnLectura()
@UseInterceptors(NoStoreInterceptor)
export class MiCuentaController {
  private readonly logger = new Logger(MiCuentaController.name);

  constructor(
    private readonly config: ConfigService,
    private readonly auth: AuthService,
    private readonly suscripciones: SuscripcionesService,
    private readonly exportacion: ExportacionService,
    private readonly borrado: BorradoService,
    private readonly eventos: EventosCuentaService,
  ) {}

  @Get("suscripcion")
  async suscripcion(@CurrentUser() user: AuthUser): Promise<MiSuscripcion> {
    const [c, ultimaExportacion] = await Promise.all([this.suscripciones.cuenta(user.id), this.eventos.ultimaExportacion(user.id)]);
    return {
      plan: c.plan,
      enPrueba: c.enPrueba,
      venceEl: c.venceEl,
      diasRestantes: c.diasRestantes,
      estado: c.estado,
      fase: c.fase,
      soloLecturaDesde: c.soloLecturaDesde,
      tokensUsados: c.tokensUsados,
      contacto: this.config.get<string>("CONTACTO_SUSCRIPCIONES")?.trim() || null,
      ultimaExportacion,
    };
  }

  @Get("pagos")
  async pagos(@CurrentUser() user: AuthUser): Promise<MiPago[]> {
    const pagos = await this.suscripciones.pagos(user.id);
    return pagos.map(({ anulable: _anulable, anuladoMotivo: _motivo, ...pago }) => pago);
  }

  /** Cuánto hay guardado: lo que se llevaría una exportación o un borrado. */
  @Get("datos")
  datos(@CurrentUser() user: AuthUser): Promise<RecuentoDatos> {
    return this.borrado.contar(alcanceDe(user));
  }

  /** ZIP con todo lo del abogado. Es POST porque lleva la contraseña: una sesión abierta no basta para llevárselo todo. */
  @Post("exportar")
  @HttpCode(200)
  @Throttle(ESTRICTO)
  async exportar(@Body() dto: ConfirmarContrasenaDto, @CurrentUser() user: AuthUser, @Res() res: Response): Promise<void> {
    const alcance = alcanceDe(user);
    await this.auth.comprobarContrasena(user.id, dto.contrasena);
    const { zip, recuento } = await this.exportacion.preparar(user, alcance);
    await this.eventos.registrar(user.id, "exportar_datos", recuento);
    res.set({
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="mis-datos-${getFechaHoraBolivia().hoyStr}.zip"`,
      "X-Content-Type-Options": "nosniff",
    });
    // Un archivo que desaparece a mitad del envío: se corta la descarga en vez de entregar un ZIP que parece completo.
    zip.on("error", (e: Error) => res.destroy(e));
    try {
      await pipeline(zip.outputStream, res);
    } catch {
      this.logger.warn(`Exportación interrumpida de la cuenta ${user.id}`);
      res.destroy();
    }
  }

  @Post("borrar-datos")
  @HttpCode(200)
  @Throttle(ESTRICTO)
  async borrarDatos(@Body() dto: BorrarDatosDto, @CurrentUser() user: AuthUser): Promise<RecuentoDatos> {
    const alcance = alcanceDe(user);
    await this.auth.comprobarContrasena(user.id, dto.contrasena);
    return this.borrado.borrarTodo(user.id, alcance);
  }
}
