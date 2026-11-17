import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { Public } from "../../auth/decorators/auth.decorators";
import { Cita } from "../../entities/cita.entity";
import { CitasService } from "../citas/citas.service";
import { DisponibilidadService } from "../citas/disponibilidad.service";
import { CreateCitaChatbotDto } from "../citas/dto/cita.dto";
import {
  ConsultarDisponibilidadDto,
  ConsultarDisponibilidadRealDto,
  CrearCitaAgenteDto,
  VerificarClienteAgenteDto,
} from "./dto/integraciones.dto";
import { IntegracionesService } from "./integraciones.service";
import { N8nWebhookGuard } from "./n8n-webhook.guard";

/**
 * Controlador exclusivo para integraciones externas (Chatbot, n8n, Agente IA).
 * Mantiene las rutas originales prefijadas con 'citas' para no alterar ningún contrato existente.
 * Para deshabilitar n8n en el futuro, basta con retirar este módulo de AppModule.
 */
@Controller("citas")
export class IntegracionesController {
  constructor(
    private readonly integracionesService: IntegracionesService,
    private readonly citasService: CitasService,
    private readonly disponibilidadService: DisponibilidadService,
  ) {}

  @Public()
  @Post("chatbot")
  @HttpCode(HttpStatus.CREATED)
  async createFromChatbot(
    @Body() createCitaDto: CreateCitaChatbotDto,
  ): Promise<Cita> {
    const citaData = {
      ...createCitaDto,
      origen: "chatbot" as const,
      creadoPorUsuarioId: undefined,
    };
    return this.citasService.create(citaData);
  }

  @Public()
  @UseGuards(N8nWebhookGuard)
  @Get("proximas-hora")
  async getCitasProximasHora(): Promise<Cita[]> {
    return this.integracionesService.getCitasProximasHora();
  }

  @Public()
  @UseGuards(N8nWebhookGuard)
  @Patch(":id/recordatorio-enviado")
  async marcarRecordatorioEnviado(@Param("id") id: string): Promise<Cita> {
    return this.integracionesService.marcarRecordatorioEnviado(id);
  }

  @Public()
  @Post("agente/verificar-cliente")
  @HttpCode(HttpStatus.OK)
  async verificarClienteAgente(
    @Body() dto: VerificarClienteAgenteDto,
  ): Promise<any> {
    try {
      const cliente =
        await this.integracionesService.buscarClientePorPlataforma(
          dto.user_id_plataforma,
          dto.plataforma,
        );

      if (!cliente) {
        return {
          existe: false,
          cliente: null,
          tiene_citas_previas: false,
        };
      }

      const citasPrevias = await this.integracionesService.contarCitasCliente(
        cliente.id,
      );

      return {
        existe: true,
        cliente: {
          id: cliente.id,
          nombre: cliente.nombreCompleto,
          telefono: cliente.telefono,
          email: cliente.email,
        },
        tiene_citas_previas: citasPrevias > 0,
        total_citas: citasPrevias,
      };
    } catch (error) {
      return {
        error: (error as any).message,
        existe: false,
      };
    }
  }

  @Public()
  @Post("agente/crear")
  @HttpCode(HttpStatus.CREATED)
  async crearCitaDesdeAgente(@Body() dto: CrearCitaAgenteDto): Promise<any> {
    try {
      return await this.integracionesService.crearCitaDesdeAgente(dto);
    } catch (error) {
      return {
        success: false,
        error: (error as any).message,
      };
    }
  }

  @Public()
  @Post("agente/disponibilidad")
  @HttpCode(HttpStatus.OK)
  async consultarDisponibilidad(
    @Body() dto: ConsultarDisponibilidadDto,
  ): Promise<any> {
    try {
      const horarios = this.disponibilidadService.generarHorariosSugeridos(
        dto.urgencia,
        dto.fecha_deseada,
      );

      return {
        especialidad: dto.especialidad,
        horarios_sugeridos: horarios,
        mensaje: `Horarios disponibles para ${dto.especialidad}`,
      };
    } catch (error) {
      return {
        error: (error as any).message,
        horarios_sugeridos: [],
      };
    }
  }

  @Public()
  @Post("agente/disponibilidad-real")
  @HttpCode(HttpStatus.OK)
  async consultarDisponibilidadReal(
    @Body() dto: ConsultarDisponibilidadRealDto,
  ): Promise<any> {
    try {
      return await this.disponibilidadService.consultarDisponibilidadReal(
        dto.abogado_nombre,
        dto.fecha,
      );
    } catch (error) {
      return {
        error: (error as any).message,
        horarios_disponibles: [],
        horarios_ocupados: [],
      };
    }
  }

  @Public()
  @Get("agente/mis-citas/:user_id_plataforma/:plataforma")
  async obtenerCitasClientePorPlataforma(
    @Param("user_id_plataforma") userId: string,
    @Param("plataforma") plataforma: string,
  ): Promise<any> {
    try {
      const cliente =
        await this.integracionesService.buscarClientePorPlataforma(
          userId,
          plataforma,
        );

      if (!cliente) {
        return {
          citas: [],
          mensaje: "No se encontraron citas",
        };
      }

      const citas = await this.citasService.findByCliente(cliente.id);

      return {
        cliente: {
          nombre: cliente.nombreCompleto,
          telefono: cliente.telefono,
        },
        total_citas: citas.length,
        citas: citas.map((c) => ({
          id: c.id,
          fecha: c.fecha,
          hora: c.hora,
          estado: c.estado,
          urgencia: c.urgencia,
          descripcion: c.descripcion,
        })),
      };
    } catch (error) {
      return {
        error: (error as any).message,
        citas: [],
      };
    }
  }
}
