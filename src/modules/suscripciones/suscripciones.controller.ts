import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Put, UseInterceptors } from "@nestjs/common";
import { AuthUser } from "../../auth/auth.types";
import { CurrentUser, Roles } from "../../auth/decorators/auth.decorators";
import { NoStoreInterceptor } from "../../common/interceptors/no-store.interceptor";
import { ActualizarPlanDto, AjustarSuscripcionDto, AnularPagoDto, CrearPlanDto, RegistrarPagoDto } from "./dto/suscripcion.dto";
import { PlanesService } from "./planes.service";
import { SuscripcionesService } from "./suscripciones.service";
import { CuentaSuscripcion, PagoVista, PlanConUso, ResumenSuscripciones } from "./suscripciones.types";

/** Planes que se ofrecen a los abogados. */
@Controller("planes")
@Roles("admin")
export class PlanesController {
  constructor(private readonly planes: PlanesService) {}

  @Get()
  listar(): Promise<PlanConUso[]> {
    return this.planes.listar();
  }

  @Post()
  crear(@Body() dto: CrearPlanDto): Promise<PlanConUso> {
    return this.planes.crear(dto);
  }

  @Put(":id")
  actualizar(@Param("id", ParseUUIDPipe) id: string, @Body() dto: ActualizarPlanDto): Promise<PlanConUso> {
    return this.planes.actualizar(id, dto);
  }
}

/** Suscripción y pagos de cada cuenta. El cobro ocurre fuera del sistema: aquí solo se registra. */
@Controller("suscripciones")
@Roles("admin")
@UseInterceptors(NoStoreInterceptor)
export class SuscripcionesController {
  constructor(private readonly suscripciones: SuscripcionesService) {}

  @Get()
  resumen(): Promise<ResumenSuscripciones> {
    return this.suscripciones.resumen();
  }

  @Post("pagos/:pagoId/anular")
  @HttpCode(200)
  anular(
    @Param("pagoId", ParseUUIDPipe) pagoId: string,
    @Body() dto: AnularPagoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CuentaSuscripcion> {
    return this.suscripciones.anularPago(pagoId, dto.motivo, user.id);
  }

  @Put(":usuarioId")
  ajustar(
    @Param("usuarioId", ParseUUIDPipe) usuarioId: string,
    @Body() dto: AjustarSuscripcionDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CuentaSuscripcion> {
    return this.suscripciones.ajustar(usuarioId, dto, user.id);
  }

  @Get(":usuarioId/pagos")
  pagos(@Param("usuarioId", ParseUUIDPipe) usuarioId: string): Promise<PagoVista[]> {
    return this.suscripciones.pagos(usuarioId);
  }

  @Post(":usuarioId/pagos")
  registrarPago(
    @Param("usuarioId", ParseUUIDPipe) usuarioId: string,
    @Body() dto: RegistrarPagoDto,
    @CurrentUser() user: AuthUser,
  ): Promise<CuentaSuscripcion> {
    return this.suscripciones.registrarPago(usuarioId, dto, user.id);
  }
}
