import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { Cita } from "../../entities/cita.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Abogado } from "../../entities/abogado.entity";
import { AreaDerecho } from "../../entities/area-derecho.entity";
import { DisponibilidadService } from "../citas/disponibilidad.service";
import { CrearCitaAgenteDto } from "./dto/integraciones.dto";

@Injectable()
export class IntegracionesService {
  private readonly logger = new Logger(IntegracionesService.name);

  constructor(
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
    @InjectRepository(Cliente)
    private readonly clienteRepository: Repository<Cliente>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
    private readonly disponibilidadService: DisponibilidadService,
  ) {}

  async buscarClientePorPlataforma(
    userId: string,
    plataforma: string,
  ): Promise<Cliente | null> {
    return await this.clienteRepository.findOne({
      where: {
        userIdPlataforma: userId,
        plataforma,
      },
    });
  }

  async contarCitasCliente(clienteId: string): Promise<number> {
    return await this.citaRepository.count({
      where: { clienteId },
    });
  }

  async crearClienteDesdeAgente(data: {
    user_id_plataforma: string;
    plataforma: string;
    nombre_completo: string;
    telefono: string;
    email?: string;
  }): Promise<Cliente> {
    const cliente = this.clienteRepository.create({
      nombreCompleto: data.nombre_completo,
      telefono: data.telefono,
      email: data.email || null,
      plataforma: data.plataforma,
      userIdPlataforma: data.user_id_plataforma,
    });

    return await this.clienteRepository.save(cliente);
  }

  async crearCitaDesdeAgente(data: CrearCitaAgenteDto): Promise<any> {
    let cliente = await this.buscarClientePorPlataforma(
      data.user_id_plataforma,
      data.plataforma,
    );

    if (!cliente) {
      cliente = await this.crearClienteDesdeAgente({
        user_id_plataforma: data.user_id_plataforma,
        plataforma: data.plataforma,
        nombre_completo: data.nombre_completo,
        telefono: data.telefono,
        email: data.email,
      });
      this.logger.log(`Cliente nuevo creado: ${cliente.nombreCompleto}`);
    } else {
      cliente.nombreCompleto = data.nombre_completo;
      cliente.telefono = data.telefono;
      if (data.email) {
        cliente.email = data.email;
      }
      cliente = await this.clienteRepository.save(cliente);
      this.logger.log(
        `Cliente existente actualizado: ${cliente.nombreCompleto}`,
      );
    }

    const areaDerecho = await this.findAreaDerechoByNombre(data.especialidad);
    if (!areaDerecho) {
      throw new NotFoundException(
        `Especialidad '${data.especialidad}' no encontrada`,
      );
    }

    let abogado: Abogado | null = null;
    if (data.abogado_nombre) {
      abogado = await this.abogadoRepository.findOne({
        where: { nombre: data.abogado_nombre, activo: true },
      });

      if (!abogado) {
        const todosAbogados = await this.abogadoRepository.find({
          where: { activo: true },
        });
        const buscado = data.abogado_nombre.toLowerCase();
        abogado =
          todosAbogados.find((a) => {
            const nom = a.nombre.toLowerCase();
            return nom.includes(buscado) || buscado.includes(nom);
          }) || null;
      }
    }

    if (!abogado) {
      abogado = await this.abogadoRepository.findOne({
        where: { activo: true },
      });
    }

    const [year, month, day] = data.fecha.split("-").map(Number);
    const [horas, minutos] = data.hora.split(":").map(Number);
    const fechaHoraCita = new Date(year, month - 1, day, horas, minutos, 0, 0);
    const ahora = new Date();

    const unMinutoAtras = new Date(ahora.getTime() - 60 * 1000);
    if (fechaHoraCita <= unMinutoAtras) {
      throw new BadRequestException(
        "No se pueden crear citas en el pasado. Por favor, elija una fecha y hora futura.",
      );
    }

    const dosHorasFuturo = new Date(ahora.getTime() + 2 * 60 * 60 * 1000);
    if (fechaHoraCita < dosHorasFuturo) {
      throw new BadRequestException(
        "Las citas deben agendarse con al menos 2 horas de anticipación.",
      );
    }

    const sesentaDiasFuturo = new Date(
      ahora.getTime() + 60 * 24 * 60 * 60 * 1000,
    );
    if (fechaHoraCita > sesentaDiasFuturo) {
      throw new BadRequestException(
        "No se pueden crear citas con más de 60 días de anticipación.",
      );
    }

    const horarioValido = this.disponibilidadService.validarHorarioLaboral(
      data.hora,
      fechaHoraCita,
    );

    if (!horarioValido.valido) {
      const horariosDisponibles = abogado
        ? await this.disponibilidadService.obtenerHorariosDisponibles(
            abogado.id,
            data.fecha,
          )
        : [];
      throw new BadRequestException(
        `${horarioValido.mensaje}. Horarios disponibles: ${horariosDisponibles.join(", ")}`,
      );
    }

    if (abogado) {
      const disponibilidad =
        await this.disponibilidadService.verificarDisponibilidadAbogado(
          abogado.id,
          data.fecha,
          data.hora,
        );

      if (!disponibilidad.disponible) {
        const horariosDisponibles =
          await this.disponibilidadService.obtenerHorariosDisponibles(
            abogado.id,
            data.fecha,
          );

        if (horariosDisponibles.length > 0) {
          throw new BadRequestException(
            `${disponibilidad.mensaje}\nHorarios disponibles para ese día: ${horariosDisponibles.join(", ")}`,
          );
        } else {
          const siguiente =
            await this.disponibilidadService.buscarSiguienteHorarioDisponible(
              abogado.id,
              data.fecha,
            );
          throw new BadRequestException(
            `${disponibilidad.mensaje}\n\n${siguiente.mensaje}`,
          );
        }
      }
    }

    const tipoCita = await this.getTipoCitaPorDefecto();
    const tipoCaso = await this.getTipoCasoPorDefecto();
    const oficina = await this.getOficinaPorDefecto();

    const cita = this.citaRepository.create({
      clienteId: cliente.id,
      abogadoId: abogado?.id || null,
      areaDerechoId: areaDerecho.id,
      tipoCasoId: tipoCaso?.id || null,
      tipoCitaId: tipoCita?.id || null,
      oficinaId: oficina?.id || null,
      fecha: data.fecha,
      hora: data.hora,
      descripcion: data.descripcion,
      urgencia: data.urgencia,
      estado: "pendiente",
      origen: "chatbot",
      telefonoContacto: data.telefono,
      recordatorioEnviado: false,
    });

    const citaGuardada = await this.citaRepository.save(cita);

    if (abogado?.userIdTelegram && abogado.recibirNotificaciones) {
      await this.notificarAbogadoNuevaCita(
        abogado,
        citaGuardada,
        cliente,
        areaDerecho,
      );
    }

    return {
      success: true,
      cita: {
        id: citaGuardada.id,
        fecha: citaGuardada.fecha,
        hora: citaGuardada.hora,
        estado: citaGuardada.estado,
        urgencia: citaGuardada.urgencia,
      },
      cliente: {
        id: cliente.id,
        nombre: cliente.nombreCompleto,
        telefono: cliente.telefono,
      },
      abogado: abogado
        ? {
            id: abogado.id,
            nombre: abogado.nombre,
          }
        : null,
      especialidad: {
        id: areaDerecho.id,
        nombre: areaDerecho.nombre,
      },
      mensaje: abogado
        ? `Cita confirmada con ${abogado.nombre} para el ${data.fecha} a las ${data.hora}`
        : `Cita agendada para el ${data.fecha} a las ${data.hora}. Se asignará un abogado pronto.`,
    };
  }

  async getCitasProximasHora(): Promise<Cita[]> {
    const ahora = new Date();
    const unaHoraDespues = new Date(ahora.getTime() + 1 * 60 * 60 * 1000);
    const dosHorasDespues = new Date(ahora.getTime() + 2 * 60 * 60 * 1000);

    const citas = await this.citaRepository.find({
      where: { estado: "confirmada" },
      relations: ["cliente", "abogado", "areaDerecho", "oficina"],
    });

    return citas.filter((cita) => {
      const [year, month, day] = cita.fecha.split("-").map(Number);
      const [horas, minutos] = cita.hora.split(":").map(Number);
      const fechaHoraCita = new Date(
        year,
        month - 1,
        day,
        horas,
        minutos,
        0,
        0,
      );

      const dentroRango =
        fechaHoraCita >= unaHoraDespues && fechaHoraCita <= dosHorasDespues;
      const noEnviado = !cita.recordatorioEnviado;
      return dentroRango && noEnviado;
    });
  }

  async marcarRecordatorioEnviado(id: string): Promise<Cita> {
    const cita = await this.citaRepository.findOne({ where: { id } });
    if (!cita) {
      throw new NotFoundException(`Cita con ID ${id} no encontrada`);
    }
    cita.recordatorioEnviado = true;
    cita.fechaRecordatorioEnviado = new Date();
    return await this.citaRepository.save(cita);
  }

  private async findAreaDerechoByNombre(
    nombre: string,
  ): Promise<AreaDerecho | null> {
    if (!nombre || typeof nombre !== "string") return null;

    const areas = await this.citaRepository.query(
      `SELECT * FROM areas_derecho WHERE LOWER(nombre) = LOWER($1) AND activo = true LIMIT 1`,
      [nombre.trim()],
    );
    return areas[0] || null;
  }

  private async getTipoCitaPorDefecto(): Promise<any> {
    const result = await this.citaRepository.query(
      `SELECT * FROM tipos_cita LIMIT 1`,
    );
    return result[0] || null;
  }

  private async getTipoCasoPorDefecto(): Promise<any> {
    const result = await this.citaRepository.query(
      `SELECT * FROM tipos_caso LIMIT 1`,
    );
    return result[0] || null;
  }

  private async getOficinaPorDefecto(): Promise<any> {
    const result = await this.citaRepository.query(
      `SELECT * FROM oficinas LIMIT 1`,
    );
    return result[0] || null;
  }

  private async notificarAbogadoNuevaCita(
    abogado: any,
    cita: any,
    cliente: any,
    areaDerecho: any,
  ): Promise<void> {
    try {
      const fechaStr =
        typeof cita.fecha === "string"
          ? cita.fecha
          : cita.fecha.toISOString().split("T")[0];
      const [year, month, day] = fechaStr.split("-").map(Number);
      const fecha = new Date(year, month - 1, day);
      const fechaFormateada = fecha.toLocaleDateString("es-BO", {
        year: "numeric",
        month: "long",
        day: "numeric",
      });

      const mensaje =
        `*NOTIFICACIÓN DE CITA*\n\n` +
        `• Cliente: ${cliente.nombreCompleto}\n` +
        `• Teléfono: ${cliente.telefono}\n` +
        `• Especialidad: ${areaDerecho.nombre}\n` +
        `• Fecha: ${fechaFormateada}\n` +
        `• Hora: ${cita.hora}\n` +
        `• Urgencia: ${cita.urgencia.toUpperCase()}\n\n` +
        `*Descripción:*\n${cita.descripcion || "Sin descripción"}\n\n` +
        `---\n` +
        `*Bufete Genesis Integrales*\n` +
        `Cochabamba, Bolivia`;

      await fetch(
        `https://api.telegram.org/bot${process.env.TELEGRAM_BOT_TOKEN}/sendMessage`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chat_id: abogado.userIdTelegram,
            text: mensaje,
            parse_mode: "Markdown",
          }),
        },
      );
    } catch (error) {
      this.logger.error("Error al notificar al abogado por Telegram:", error);
    }
  }
}
