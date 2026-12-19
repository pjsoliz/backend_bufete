import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from "typeorm";

export type TipoEscrito =
  | "demanda"
  | "contestacion"
  | "memorial"
  | "recurso"
  | "otro"
  | "dictamen"
  | "informe_cliente"
  | "conciliacion"
  | "estrategia_probatoria";
export type EstadoFlujo = "en_curso" | "completado" | "fallido";
export type PasoFlujo = "redactor" | "contraparte" | "juez";

/**
 * Flujo de redacción (Redactor -> Contraparte -> Juez, hasta 2 correcciones). Solo guarda texto ANÓNIMO: las
 * instrucciones del abogado se guardan ya anonimizadas.
 */
@Entity("ia_flujos")
export class IaFlujo {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "varchar", length: 30, name: "tipo_escrito" })
  tipoEscrito: TipoEscrito;

  @Column({ type: "jsonb", name: "documento_ids", default: () => "'[]'" })
  documentoIds: string[];

  @Column({ type: "text", name: "instrucciones_anonimas", nullable: true })
  instruccionesAnonimas: string | null;

  @Column({ type: "varchar", length: 20, default: "en_curso" })
  estado: EstadoFlujo;

  @Column({ type: "smallint", default: 0 })
  vuelta: number;

  @Column({ type: "varchar", length: 20, name: "paso_actual", default: "redactor" })
  pasoActual: PasoFlujo;

  @Column({ type: "uuid", name: "tarea_actual_id", nullable: true })
  tareaActualId: string | null;

  @Column({ type: "uuid", name: "borrador_id", nullable: true })
  borradorId: string | null;

  @Column({ type: "varchar", length: 40, name: "error_codigo", nullable: true })
  errorCodigo: string | null;

  /** Seudónimos de los documentos e instrucciones enviados: solo esos se rehidratan en el borrador. */
  @Column({ type: "text", array: true, name: "seudonimos_enviados", default: () => "'{}'" })
  seudonimosEnviados: string[];

  /** Escenario de prueba del proveedor falso (cabecera `x-ia-escenario`); solo fuera de producción. */
  @Column({ type: "varchar", length: 20, nullable: true })
  escenario: string | null;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
