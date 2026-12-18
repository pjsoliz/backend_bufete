import { Injectable } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { Repository } from "typeorm";
import { IaAuditoria } from "../../entities/ia-auditoria.entity";
import { getFechaHoraBolivia } from "../citas/citas.constants";

export interface RegistroIa {
  tareaId: string | null;
  usuarioId: string | null;
  casoId: string | null;
  agente: string;
  proveedor: string;
  modelo?: string | null;
  promptVersion?: string | null;
  huellaPrompt?: string | null;
  tokensEntrada?: number;
  tokensSalida?: number;
  duracionMs?: number;
  /** Id del recurso (flujo, borrador). */
  referenciaId?: string | null;
  /** `ok`, el código del error o la acción (crear_flujo, ver_borrador...). */
  resultado: string;
}

/** Auditoría de IA: ids, agente, versión, huella y cifras. Nunca contenido ni datos personales. */
@Injectable()
export class IaAuditoriaService {
  constructor(
    @InjectRepository(IaAuditoria)
    private readonly repository: Repository<IaAuditoria>,
  ) {}

  async registrar(r: RegistroIa): Promise<void> {
    await this.repository.insert({
      tareaId: r.tareaId,
      usuarioId: r.usuarioId,
      casoId: r.casoId,
      agente: r.agente,
      proveedor: r.proveedor,
      modelo: r.modelo ?? null,
      promptVersion: r.promptVersion ?? null,
      huellaPrompt: r.huellaPrompt ?? null,
      tokensEntrada: r.tokensEntrada ?? 0,
      tokensSalida: r.tokensSalida ?? 0,
      duracionMs: Math.round(r.duracionMs ?? 0),
      referenciaId: r.referenciaId ?? null,
      resultado: r.resultado,
    });
  }

  /**
   * Registra `ver_resultado_ia` (sin contenido) una sola vez por tarea y usuario; un índice único parcial lo
   * garantiza aun con peticiones simultáneas.
   */
  async registrarVistaResultado(r: {
    tareaId: string;
    usuarioId: string;
    casoId: string;
    agente: string;
    proveedor: string;
    promptVersion: string;
  }): Promise<void> {
    await this.repository.query(
      `INSERT INTO ia_auditoria (tarea_id, usuario_id, caso_id, agente, proveedor, prompt_version, resultado)
       VALUES ($1, $2, $3, $4, $5, $6, 'ver_resultado_ia')
       ON CONFLICT (tarea_id, usuario_id) WHERE resultado = 'ver_resultado_ia' DO NOTHING`,
      [r.tareaId, r.usuarioId, r.casoId, r.agente, r.proveedor, r.promptVersion],
    );
  }

  /**
   * Tokens (entrada + salida) gastados hoy, con el día contado en hora de Bolivia (UTC-4). Con `usuarioId`, solo
   * los de ese usuario.
   */
  async tokensDeHoy(usuarioId?: string | null): Promise<number> {
    const { hoyStr } = getFechaHoraBolivia();
    const inicioDelDia = new Date(`${hoyStr}T04:00:00.000Z`);
    const filas: { total: string | null }[] = await this.repository.query(
      `SELECT COALESCE(SUM(tokens_entrada + tokens_salida), 0)::bigint AS total FROM ia_auditoria
        WHERE fecha >= $1${usuarioId ? " AND usuario_id = $2" : ""}`,
      usuarioId ? [inicioDelDia, usuarioId] : [inicioDelDia],
    );
    return Number(filas[0]?.total ?? 0);
  }
}
