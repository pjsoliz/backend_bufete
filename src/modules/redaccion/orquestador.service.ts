import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { DataSource, EntityManager } from "typeorm";
import { CitaVerificada, IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo, PasoFlujo } from "../../entities/ia-flujo.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { etiquetaVersion } from "../ia/agentes";
import { TOPE_TOTAL_TAREA_MS } from "../ia/ia-config";
import { IaColaService } from "../ia/ia-cola.service";
import {
  ContenidoBorrador,
  ContextoFlujo,
  esContextoFlujo,
  EvaluacionJuez,
  InformeContraparte,
  MAX_VUELTAS,
  textoDeBorrador,
} from "../ia/redaccion-tipos";
import { NormasService } from "../normas/normas.service";
import { verificarCitas } from "./verificador-citas";

const INTERVALO_REVISION_MS = 30_000;
/** Un flujo `en_curso` sin avanzar durante tanto tiempo (9 veces el tope total de una tarea) pasa a `fallido`. */
export const TOPE_FLUJO_SIN_AVANCE_MS = 9 * TOPE_TOTAL_TAREA_MS;

/**
 * Orquesta el flujo de redacción en el servidor: cuando la tarea actual de un flujo termina, la cola avisa aquí y
 * se encola la siguiente (Redactor -> Contraparte -> Juez, y hasta 2 vueltas de corrección). Cada avance es una
 * transacción que bloquea la fila del flujo y solo actúa si la tarea terminada sigue siendo la actual: no puede
 * encolar dos veces el mismo paso (además lo impide el índice único `ux_ia_tareas_flujo_paso`).
 * Al arrancar, y cada 30 s, retoma los flujos `en_curso` cuya tarea actual ya terminó (por si se cayó el proceso o
 * falló el aviso).
 *
 * Solo lee y escribe texto ANÓNIMO: nunca toca el texto real que el abogado edita en un borrador (lo maneja solo
 * `BorradoresService`).
 */
@Injectable()
export class OrquestadorService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OrquestadorService.name);
  private temporizador: NodeJS.Timeout | null = null;
  private revisando = false;

  constructor(
    private readonly dataSource: DataSource,
    private readonly cola: IaColaService,
    private readonly normas: NormasService,
  ) {}

  onModuleInit(): void {
    this.cola.registrarAlTerminar((tarea) => this.avanzar(tarea.id));
    void this.retomar();
    this.temporizador = setInterval(() => void this.retomar(), INTERVALO_REVISION_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }

  /** Avanza los flujos `en_curso` cuya tarea actual terminó y marca como fallidos los que perdieron su tarea. */
  async retomar(): Promise<void> {
    if (this.revisando) return;
    this.revisando = true;
    try {
      const terminadas: { id: string }[] = await this.dataSource.query(
        `SELECT t.id FROM ia_flujos f JOIN ia_tareas t ON t.id = f.tarea_actual_id
          WHERE f.estado = 'en_curso' AND t.estado IN ('completada', 'fallida')`,
      );
      for (const t of terminadas) {
        // Un fallo en un flujo no debe frenar a los demás: solo se registra el id de la tarea.
        try {
          await this.avanzar(t.id);
        } catch {
          this.logger.warn(`No se pudo avanzar el flujo de la tarea ${t.id}`);
        }
      }
      // Ningún flujo puede quedarse `en_curso` para siempre.
      const vencidos: { id: string }[] = await this.dataSource.query(
        `UPDATE ia_flujos SET estado = 'fallido', error_codigo = 'tiempo_agotado', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso' AND updated_at < LOCALTIMESTAMP - make_interval(secs => $1)
          RETURNING id`,
        [TOPE_FLUJO_SIN_AVANCE_MS / 1000],
      );
      const filasVencidas: unknown[] = Array.isArray(vencidos[0]) ? vencidos[0] : vencidos;
      for (const f of filasVencidas) this.logger.warn(`Flujo ${(f as { id: string }).id} fallido por tiempo agotado`);
      await this.dataSource.query(
        `UPDATE ia_flujos SET estado = 'fallido', error_codigo = 'tarea_perdida', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso'
            AND (tarea_actual_id IS NULL OR NOT EXISTS (SELECT 1 FROM ia_tareas t WHERE t.id = ia_flujos.tarea_actual_id))`,
      );
    } catch {
      this.logger.warn("No se pudieron revisar los flujos de redacción en curso; se reintenta en 30 s");
    } finally {
      this.revisando = false;
    }
  }

  /** Avanza el flujo cuya tarea actual es `tareaId`, si esa tarea ya terminó. Sin efecto si no es la actual. */
  async avanzar(tareaId: string): Promise<void> {
    // La verificación de citas consulta el corpus: se hace ANTES de tomar el bloqueo del flujo.
    const citasPrevias = await this.citasPrevias(tareaId);
    await this.dataSource.transaction(async (em) => {
      const bloqueo: { id: string }[] = await em.query(
        "SELECT id FROM ia_flujos WHERE tarea_actual_id = $1 AND estado = 'en_curso' FOR UPDATE",
        [tareaId],
      );
      if (bloqueo.length === 0) return;
      const flujo = await em.findOne(IaFlujo, { where: { id: bloqueo[0].id } });
      const tarea = await em.findOne(IaTarea, { where: { id: tareaId } });
      if (!flujo || !tarea) return;
      if (tarea.estado === "fallida") {
        await em.update(IaFlujo, { id: flujo.id }, { estado: "fallido", errorCodigo: tarea.errorCodigo ?? "error_proveedor" });
        this.logger.warn(`Flujo ${flujo.id} fallido en el paso ${flujo.pasoActual}: ${tarea.errorCodigo ?? "error_proveedor"}`);
        return;
      }
      if (tarea.estado !== "completada") return;
      if (tarea.resultado == null) {
        // Completada sin resultado: no hay nada que pasar al paso siguiente.
        await em.update(IaFlujo, { id: flujo.id }, { estado: "fallido", errorCodigo: "error_proveedor" });
        this.logger.warn(`Flujo ${flujo.id} fallido: la tarea ${tarea.id} terminó sin resultado`);
        return;
      }
      const base = this.contextoBase(flujo, tarea);
      if (!base) {
        await em.update(IaFlujo, { id: flujo.id }, { estado: "fallido", errorCodigo: "error_proveedor" });
        return;
      }
      if (flujo.pasoActual === "redactor") {
        await this.encolar(em, flujo, "contraparte", flujo.vuelta, {
          ...base,
          borrador: tarea.resultado as ContenidoBorrador,
          informe: null,
          evaluacion: null,
        });
        await em.update(IaFlujo, { id: flujo.id }, { pasoActual: "contraparte" });
      } else if (flujo.pasoActual === "contraparte") {
        await this.encolar(em, flujo, "juez", flujo.vuelta, {
          ...base,
          informe: tarea.resultado as InformeContraparte,
          evaluacion: null,
        });
        await em.update(IaFlujo, { id: flujo.id }, { pasoActual: "juez" });
      } else {
        await this.cerrarVuelta(em, flujo, tarea, base, citasPrevias);
      }
    });
  }

  /** Citas del borrador que evaluó el juez, verificadas contra el corpus (null si la tarea no es un juez terminado). */
  private async citasPrevias(tareaId: string): Promise<CitaVerificada[] | null> {
    const tarea = await this.dataSource.manager.findOne(IaTarea, { where: { id: tareaId } });
    if (!tarea || tarea.estado !== "completada" || tarea.agente !== "juez" || !esContextoFlujo(tarea.contexto)) return null;
    const borrador = tarea.contexto.borrador;
    return borrador ? verificarCitas(this.normas, borrador.citas, textoDeBorrador(borrador)) : null;
  }

  /** Contexto de la tarea terminada (para copiar lo que los pasos siguientes necesitan). */
  private contextoBase(flujo: IaFlujo, tarea: IaTarea): ContextoFlujo | null {
    if (!esContextoFlujo(tarea.contexto)) return null;
    return { ...tarea.contexto, instrucciones: flujo.instruccionesAnonimas ?? null };
  }

  /** Tras el juez: guarda la versión del borrador y decide si hay otra vuelta de corrección o termina. */
  private async cerrarVuelta(
    em: EntityManager,
    flujo: IaFlujo,
    tarea: IaTarea,
    base: ContextoFlujo,
    citasPrevias: CitaVerificada[] | null,
  ): Promise<void> {
    const contenido = base.borrador;
    const informe = base.informe;
    const evaluacion = tarea.resultado as EvaluacionJuez;
    if (!contenido || !informe) {
      await em.update(IaFlujo, { id: flujo.id }, { estado: "fallido", errorCodigo: "error_proveedor" });
      return;
    }
    const citas = citasPrevias ?? (await verificarCitas(this.normas, contenido.citas, textoDeBorrador(contenido)));
    const filas: { version: number }[] = await em.query(
      "SELECT COALESCE(MAX(version), 0) + 1 AS version FROM ia_borradores WHERE flujo_id = $1",
      [flujo.id],
    );
    const borrador = await em.save(
      em.create(IaBorrador, {
        casoId: flujo.casoId,
        flujoId: flujo.id,
        version: Number(filas[0].version),
        contenidoAnonimo: contenido,
        informeContraparte: informe,
        evaluacionJuez: evaluacion,
        citas,
        estado: "borrador",
        creadoPor: flujo.creadoPorUsuarioId,
      }),
    );
    if (evaluacion.correccionesObligatorias.length > 0 && flujo.vuelta < MAX_VUELTAS) {
      const vuelta = flujo.vuelta + 1;
      await this.encolar(em, flujo, "redactor", vuelta, { ...base, borrador: contenido, informe, evaluacion });
      await em.update(IaFlujo, { id: flujo.id }, { vuelta, pasoActual: "redactor", borradorId: borrador.id });
    } else {
      await em.update(
        IaFlujo,
        { id: flujo.id },
        { estado: "completado", borradorId: borrador.id, errorCodigo: null },
      );
      this.logger.log(`Flujo ${flujo.id} completado en la vuelta ${flujo.vuelta}`);
    }
  }

  private async encolar(
    em: EntityManager,
    flujo: IaFlujo,
    agente: PasoFlujo,
    vuelta: number,
    contexto: ContextoFlujo,
  ): Promise<void> {
    const tarea = await em.save(
      em.create(IaTarea, {
        casoId: flujo.casoId,
        agente,
        documentoIds: flujo.documentoIds,
        estado: "en_cola",
        promptVersion: etiquetaVersion(agente),
        resultado: null,
        errorCodigo: null,
        intentos: 0,
        escenario: flujo.escenario,
        seudonimosEnviados: [],
        creadoPorUsuarioId: flujo.creadoPorUsuarioId,
        flujoId: flujo.id,
        flujoVuelta: vuelta,
        contexto,
      }),
    );
    await em.update(IaFlujo, { id: flujo.id }, { tareaActualId: tarea.id });
  }
}
