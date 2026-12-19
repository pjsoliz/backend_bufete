import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from "typeorm";
import { CitaVerificada } from "./ia-borrador.entity";

export type EstadoRevision = "en_curso" | "completado" | "fallido";

/**
 * Revisión crítica de un borrador o de un documento revisado del caso (agente `revisor_critico`). No guarda el
 * resultado: vive ANONIMIZADO en `ia_tareas.resultado` y se rehidrata solo al responder al abogado del caso. Aquí solo
 * hay estado, ids y las citas verificadas (públicas). Exactamente uno de `borradorId` y `documentoId` está presente.
 */
@Entity("ia_revisiones")
export class IaRevision {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "uuid", name: "borrador_id", nullable: true })
  borradorId: string | null;

  @Column({ type: "uuid", name: "documento_id", nullable: true })
  documentoId: string | null;

  @Column({ type: "uuid", name: "tarea_id", nullable: true })
  tareaId: string | null;

  @Column({ type: "varchar", length: 20, default: "en_curso" })
  estado: EstadoRevision;

  @Column({ type: "varchar", length: 40, name: "error_codigo", nullable: true })
  errorCodigo: string | null;

  @Column({ type: "jsonb", default: () => "'[]'" })
  citas: CitaVerificada[];

  @Column({ type: "uuid", name: "creado_por", nullable: true })
  creadoPor: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
