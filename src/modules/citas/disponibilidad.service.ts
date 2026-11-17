import {
  BadRequestException,
  ConflictException,
  Injectable,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { Cita } from "../../entities/cita.entity";
import { Abogado } from "../../entities/abogado.entity";
import { HORARIOS_LABORALES_BASE } from "./citas.constants";

@Injectable()
export class DisponibilidadService {
  constructor(
    @InjectRepository(Cita)
    private readonly citaRepository: Repository<Cita>,
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  /**
   * Valida disponibilidad básica para crear o editar una cita:
   * - No fines de semana (sábado o domingo).
   * - Sin colisión de horario para el mismo abogado.
   */
  async validateCitaDisponibilidad(
    abogadoId: string,
    fecha: string | Date,
    hora: string,
    citaIdExcluir?: string,
  ): Promise<void> {
    const horaNormalizada = hora.toString().substring(0, 5);
    const fechaString =
      typeof fecha === "string" ? fecha : fecha.toISOString().split("T")[0];

    const [year, month, day] = fechaString.split("-").map(Number);
    const fechaObj = new Date(year, month - 1, day);
    const diaSemana = fechaObj.getDay();

    if (diaSemana === 0 || diaSemana === 6) {
      throw new BadRequestException(
        "No se pueden programar citas los fines de semana (sábados o domingos)",
      );
    }

    const citasDelDia = await this.citaRepository.find({
      where: {
        abogadoId,
        fecha: fechaString,
        estado: In(["pendiente", "confirmada"]),
      },
    });

    const citaExistente = citasDelDia.find((cita) => {
      if (citaIdExcluir && cita.id === citaIdExcluir) {
        return false;
      }
      return cita.hora.toString().substring(0, 5) === horaNormalizada;
    });

    if (citaExistente) {
      throw new ConflictException(
        "Ya existe una cita para este abogado en la fecha y hora especificadas",
      );
    }
  }

  /**
   * Consulta la disponibilidad real de un abogado en una fecha concreta.
   * Usado por el agente/chatbot.
   */
  async consultarDisponibilidadReal(
    abogadoNombre: string,
    fecha: string,
  ): Promise<{
    encontrado: boolean;
    abogado?: string;
    fecha?: string;
    horarios_ocupados: string[];
    horarios_disponibles: string[];
    mensaje: string;
  }> {
    const abogados = await this.abogadoRepository.find({
      where: { activo: true },
    });
    const nombreBuscado = abogadoNombre.toLowerCase();
    const abogado = abogados.find(
      (a) =>
        a.nombre.toLowerCase().includes(nombreBuscado) ||
        nombreBuscado.includes(a.nombre.toLowerCase()),
    );

    if (!abogado) {
      return {
        encontrado: false,
        mensaje: `No se encontró el abogado: ${abogadoNombre}`,
        horarios_ocupados: [],
        horarios_disponibles: [],
      };
    }

    const citasDelDia = await this.citaRepository.find({
      where: {
        abogadoId: abogado.id,
        fecha,
        estado: In(["pendiente", "confirmada"]),
      },
      select: ["hora"],
    });

    const horariosOcupados = citasDelDia.map((c) =>
      c.hora.toString().substring(0, 5),
    );
    const horariosDisponibles = HORARIOS_LABORALES_BASE.filter(
      (h) => !horariosOcupados.includes(h),
    );

    return {
      encontrado: true,
      abogado: abogado.nombre,
      fecha,
      horarios_ocupados: horariosOcupados,
      horarios_disponibles: [...horariosDisponibles],
      mensaje:
        horariosDisponibles.length > 0
          ? `${abogado.nombre} tiene ${horariosDisponibles.length} horarios disponibles el ${fecha}`
          : `${abogado.nombre} no tiene horarios disponibles el ${fecha}`,
    };
  }

  /**
   * Genera horarios sugeridos según la urgencia en los próximos 3 días laborables.
   */
  generarHorariosSugeridos(
    urgencia: string,
    _fechaDeseada?: string,
  ): Array<{ fecha: string; hora: string; disponible: boolean }> {
    const sugerencias: Array<{
      fecha: string;
      hora: string;
      disponible: boolean;
    }> = [];
    const hoy = new Date();

    let diasAdelante = 7;
    if (urgencia === "alta") diasAdelante = 1;
    if (urgencia === "media") diasAdelante = 3;

    let diasEncontrados = 0;
    let intento = 0;

    while (diasEncontrados < 3 && intento < 30) {
      intento++;
      const fecha = new Date(hoy);
      fecha.setDate(fecha.getDate() + diasAdelante + (intento - 1));
      const diaSemana = fecha.getDay();

      if (diaSemana === 0 || diaSemana === 6) {
        continue;
      }

      const fechaStr = fecha.toISOString().split("T")[0];
      sugerencias.push(
        { fecha: fechaStr, hora: "09:00", disponible: true },
        { fecha: fechaStr, hora: "11:00", disponible: true },
        { fecha: fechaStr, hora: "14:00", disponible: true },
        { fecha: fechaStr, hora: "16:00", disponible: true },
      );
      diasEncontrados++;
    }

    return sugerencias;
  }

  validarHorarioLaboral(
    hora: string,
    fecha: Date,
  ): { valido: boolean; mensaje?: string } {
    const diaSemana = fecha.getDay();

    if (diaSemana === 0 || diaSemana === 6) {
      return {
        valido: false,
        mensaje: "Solo se atiende de lunes a viernes (no sábados ni domingos)",
      };
    }

    if (!HORARIOS_LABORALES_BASE.includes(hora as any)) {
      return {
        valido: false,
        mensaje:
          "Horario no permitido. Horarios disponibles: mañana 8:00-11:00, tarde 14:00-16:00",
      };
    }

    return { valido: true };
  }

  async verificarDisponibilidadAbogado(
    abogadoId: string,
    fecha: string,
    hora: string,
  ): Promise<{ disponible: boolean; mensaje?: string }> {
    const citasDelDia = await this.citaRepository.find({
      where: {
        abogadoId,
        fecha,
        estado: In(["pendiente", "confirmada"]),
      },
    });

    const horaNormalizada = hora.substring(0, 5);
    const citaExistente = citasDelDia.find(
      (cita) => cita.hora.toString().substring(0, 5) === horaNormalizada,
    );

    if (citaExistente) {
      return {
        disponible: false,
        mensaje: `El abogado ya tiene una cita a las ${hora}.`,
      };
    }

    return { disponible: true };
  }

  async obtenerHorariosDisponibles(
    abogadoId: string,
    fecha: string,
  ): Promise<string[]> {
    const citasDelDia = await this.citaRepository.find({
      where: {
        abogadoId,
        fecha,
        estado: In(["pendiente", "confirmada"]),
      },
      select: ["hora"],
    });

    const horariosOcupados = citasDelDia.map((cita) =>
      cita.hora.toString().substring(0, 5),
    );

    return HORARIOS_LABORALES_BASE.filter((h) => !horariosOcupados.includes(h));
  }

  async buscarSiguienteHorarioDisponible(
    abogadoId: string,
    fechaPreferida: string,
  ): Promise<{ fecha: string; hora: string; mensaje: string }> {
    const horariosDisponiblesMismoDia = await this.obtenerHorariosDisponibles(
      abogadoId,
      fechaPreferida,
    );

    if (horariosDisponiblesMismoDia.length > 0) {
      const [year, month, day] = fechaPreferida.split("-").map(Number);
      const fechaObj = new Date(year, month - 1, day);

      const fechaFormateada = fechaObj.toLocaleDateString("es-BO", {
        weekday: "long",
        year: "numeric",
        month: "long",
        day: "numeric",
      });

      const listaHorarios = horariosDisponiblesMismoDia
        .map((h) => `• ${h}`)
        .join("\n");

      return {
        fecha: fechaPreferida,
        hora: horariosDisponiblesMismoDia[0],
        mensaje: `Horarios disponibles para el ${fechaFormateada}:\n${listaHorarios}\n\nPor favor, elija uno de estos horarios.`,
      };
    }

    const [year, month, day] = fechaPreferida.split("-").map(Number);
    const fechaBusqueda = new Date(year, month - 1, day);
    fechaBusqueda.setDate(fechaBusqueda.getDate() + 1);

    for (let i = 0; i < 15; i++) {
      const diaSemana = fechaBusqueda.getDay();

      if (diaSemana !== 0 && diaSemana !== 6) {
        const fechaBusquedaStr = fechaBusqueda.toISOString().split("T")[0];
        const horariosDisponibles = await this.obtenerHorariosDisponibles(
          abogadoId,
          fechaBusquedaStr,
        );

        if (horariosDisponibles.length > 0) {
          const fechaFormateada = fechaBusqueda.toLocaleDateString("es-BO", {
            weekday: "long",
            year: "numeric",
            month: "long",
            day: "numeric",
          });

          const listaHorarios = horariosDisponibles
            .map((h) => `• ${h}`)
            .join("\n");

          return {
            fecha: fechaBusquedaStr,
            hora: horariosDisponibles[0],
            mensaje: `El día solicitado está completamente ocupado.\n\nEl siguiente día disponible es:\n${fechaFormateada}\n\nHorarios disponibles:\n${listaHorarios}\n\nPor favor, elija uno de estos horarios.`,
          };
        }
      }

      fechaBusqueda.setDate(fechaBusqueda.getDate() + 1);
    }

    return {
      fecha: "",
      hora: "",
      mensaje:
        "No hay disponibilidad en los próximos 15 días hábiles. Por favor, contacte directamente al bufete.",
    };
  }
}
