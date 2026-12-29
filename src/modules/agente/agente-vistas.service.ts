import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, Repository } from "typeorm";
import { IaConversacion } from "../../entities/ia-conversacion.entity";
import { IaMensaje, TipoReferencia } from "../../entities/ia-mensaje.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { esSalidaEspecialista, SalidaEspecialista } from "../ia/chat-tipos";
import { ADVERTENCIA_DATOS_AJENOS } from "../ia/ia.service";
import { rehidratar } from "../ia/rehidratar";
import { ConversacionVista, MensajeVista, RespuestaVista } from "./dto/agente.dto";

/** Mensajes que devuelve `GET /conversaciones/:id` y conversaciones que lista `GET /conversaciones`. */
const MAX_MENSAJES_VISTA = 100;
export const ADVERTENCIA_CITAS_CHAT =
  "Hay normas citadas sin verificar o derogadas: confírmalas contra la norma oficial antes de usarlas";

const RANGO_ROL: Record<string, number> = { abogado: 0, asistente: 1, accion: 2 };

/** Cronológico; la pregunta y su respuesta se crean en la misma transacción (misma marca de tiempo): primero la pregunta. */
export function ordenarMensajes(filas: IaMensaje[]): IaMensaje[] {
  return [...filas].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (RANGO_ROL[a.rol] ?? 3) - (RANGO_ROL[b.rol] ?? 3),
  );
}

export interface ContextoVista {
  inverso: Map<string, string>;
  enviados: Set<string>;
}

/**
 * Vistas del chat para el dueño: rehidrata lo guardado, que es anónimo, solo con los seudónimos que
 * salieron hacia la IA. Quien llama ya comprobó el acceso a la conversación.
 */
@Injectable()
export class AgenteVistasService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly anonimizacion: AnonimizacionService,
    @InjectRepository(IaMensaje) private readonly mensajes: Repository<IaMensaje>,
  ) {}

  async contextoDeVista(conversacion: IaConversacion): Promise<ContextoVista> {
    const inverso = conversacion.casoId
      ? await this.anonimizacion.mapaInverso(conversacion.casoId)
      : new Map<string, string>();
    return { inverso, enviados: new Set(conversacion.seudonimosEnviados ?? []) };
  }

  /** Con `maximo` null salen todos los mensajes (exportación). */
  async aVistaConversacion(conversacion: IaConversacion, maximo: number | null = MAX_MENSAJES_VISTA): Promise<ConversacionVista> {
    const filas = await this.mensajes.find({
      where: { conversacionId: conversacion.id },
      order: { createdAt: "DESC" },
      take: maximo ?? undefined,
    });
    const ctx = await this.contextoDeVista(conversacion);
    const mensajes: MensajeVista[] = [];
    for (const m of ordenarMensajes(filas)) mensajes.push(await this.aVistaMensaje(m, ctx));
    const titulo = String(rehidratar(conversacion.titulo, ctx.inverso, ctx.enviados).valor);
    return { id: conversacion.id, titulo, casoId: conversacion.casoId, especialidad: conversacion.especialidad, mensajes };
  }

  async aVistaMensaje(m: IaMensaje, ctx: ContextoVista): Promise<MensajeVista> {
    const advertencias: string[] = [];
    let texto: string | null = null;
    let respuesta: RespuestaVista | null = null;
    if (m.rol === "abogado" && m.textoAnonimo !== null) {
      texto = String(rehidratar(m.textoAnonimo, ctx.inverso, ctx.enviados).valor);
    } else if (m.rol === "asistente" && esSalidaEspecialista(m.contenido)) {
      const r = rehidratar(m.contenido, ctx.inverso, ctx.enviados);
      const c = r.valor as SalidaEspecialista;
      respuesta = {
        texto: c.respuesta,
        faltantes: c.faltantes,
        fuentesNoVerificables: c.fuentesNoVerificables,
        accionSugerida: c.accionSugerida,
        confianza: c.confianza,
      };
      if (r.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    const citas = m.citas ?? [];
    if (citas.some((c) => c.estado !== "verificada")) advertencias.push(ADVERTENCIA_CITAS_CHAT);
    return {
      id: m.id,
      rol: m.rol,
      estado: m.estado,
      errorCodigo: m.errorCodigo,
      especialidad: m.especialidad,
      createdAt: m.createdAt,
      texto,
      respuesta,
      citas,
      citasACuidar: citas.filter((c) => c.estado !== "verificada"),
      referencia:
        m.referenciaTipo && m.referenciaId
          ? { tipo: m.referenciaTipo, id: m.referenciaId, estado: await this.estadoDeReferencia(m.referenciaTipo, m.referenciaId) }
          : null,
      advertencias,
    };
  }

  /** Estado actual del recurso al que apunta un vínculo (`eliminado` si ya no existe). */
  private async estadoDeReferencia(tipo: TipoReferencia, id: string): Promise<string> {
    const consulta: Record<TipoReferencia, string> = {
      analisis: "SELECT estado FROM ia_analisis WHERE id = $1",
      flujo: "SELECT estado FROM ia_flujos WHERE id = $1",
      borrador: "SELECT estado FROM ia_borradores WHERE id = $1",
      revision: "SELECT estado FROM ia_revisiones WHERE id = $1",
      admision: "SELECT CASE WHEN estado = 'admision' THEN 'pendiente' ELSE 'confirmada' END AS estado FROM casos WHERE id = $1",
    };
    const filas: { estado: string }[] = await this.dataSource.query(consulta[tipo], [id]);
    if (filas[0]) return filas[0].estado;
    if (tipo === "admision") {
      // Una admisión cerrada por pasos (documentos pasados a otro caso, o solo cliente) ya no tiene fila: se sabe por el rastro.
      const rastro: { resultado: string }[] = await this.dataSource.query(
        `SELECT resultado FROM ia_auditoria WHERE caso_id = $1 AND resultado IN ('confirmar_pasos', 'cerrar_admision')
          ORDER BY fecha DESC LIMIT 1`,
        [id],
      );
      if (rastro[0]) return rastro[0].resultado === "confirmar_pasos" ? "confirmada" : "cerrada";
    }
    return "eliminado";
  }
}
