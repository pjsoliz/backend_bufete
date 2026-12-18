import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from "typeorm";

export type EstadoTareaIa = "en_cola" | "procesando" | "completada" | "fallida";

/** Tarea asíncrona de un agente de IA. `resultado` se guarda anonimizado (seudónimos); nunca datos reales. */
@Entity("ia_tareas")
export class IaTarea {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  /** NULL solo en una consulta de chat sin caso (entonces `conversacionId` está presente). */
  @Column({ type: "uuid", name: "caso_id", nullable: true })
  casoId: string | null;

  @Column({ type: "varchar", length: 40 })
  agente: string;

  @Column({ type: "jsonb", name: "documento_ids", default: () => "'[]'" })
  documentoIds: string[];

  @Column({ type: "varchar", length: 20, default: "en_cola" })
  estado: EstadoTareaIa;

  @Column({ type: "varchar", length: 20, name: "prompt_version" })
  promptVersion: string;

  @Column({ type: "jsonb", nullable: true })
  resultado: unknown;

  @Column({ type: "varchar", length: 40, name: "error_codigo", nullable: true })
  errorCodigo: string | null;

  @Column({ type: "integer", default: 0 })
  intentos: number;

  /** Escenario de prueba del proveedor falso (cabecera `x-ia-escenario`); solo fuera de producción. */
  @Column({ type: "varchar", length: 20, nullable: true })
  escenario: string | null;

  /** Seudónimos presentes en los textos enviados a la IA: solo esos se rehidratan al responder. */
  @Column({ type: "text", array: true, name: "seudonimos_enviados", default: () => "'{}'" })
  seudonimosEnviados: string[];

  /** Flujo de redacción al que pertenece (solo redactor, contraparte y juez). */
  @Column({ type: "uuid", name: "flujo_id", nullable: true })
  flujoId: string | null;

  @Column({ type: "smallint", name: "flujo_vuelta", nullable: true })
  flujoVuelta: number | null;

  /** Entrada ANÓNIMA del paso del flujo (tipo de escrito, instrucciones, artículos, borrador anterior...). */
  @Column({ type: "jsonb", nullable: true })
  contexto: unknown;

  /** Conversación del módulo Agente a la que pertenece (recepcionista y especialistas). */
  @Column({ type: "uuid", name: "conversacion_id", nullable: true })
  conversacionId: string | null;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
