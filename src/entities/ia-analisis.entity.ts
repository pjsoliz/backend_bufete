import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from "typeorm";
import { CitaVerificada } from "./ia-borrador.entity";

export type EstadoAnalisis = "en_curso" | "completado" | "fallido";

/**
 * Análisis de un documento recibido (agente `analista`) y, si se pidió, el flujo de redacción de la respuesta.
 * No guarda el resultado del analista: vive ANONIMIZADO en `ia_tareas.resultado` y se rehidrata solo al responder al
 * abogado del caso. Aquí solo hay estado, ids y las citas verificadas (públicas).
 */
@Entity("ia_analisis")
export class IaAnalisis {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "uuid", name: "documento_id" })
  documentoId: string;

  @Column({ type: "uuid", name: "tarea_id", nullable: true })
  tareaId: string | null;

  @Column({ type: "uuid", name: "flujo_id", nullable: true })
  flujoId: string | null;

  @Column({ type: "boolean", name: "proponer_respuesta", default: true })
  proponerRespuesta: boolean;

  @Column({ type: "varchar", length: 20, default: "en_curso" })
  estado: EstadoAnalisis;

  @Column({ type: "varchar", length: 40, name: "error_codigo", nullable: true })
  errorCodigo: string | null;

  /** Por qué no hay respuesta propuesta (no se pudo iniciar o el flujo falló); null si no hubo problema. */
  @Column({ type: "varchar", length: 40, name: "respuesta_codigo", nullable: true })
  respuestaCodigo: string | null;

  /** Puntos clave del analista descartados por mencionar seudónimos que no estaban en el documento. */
  @Column({ type: "smallint", name: "puntos_descartados", default: 0 })
  puntosDescartados: number;

  @Column({ type: "jsonb", default: () => "'[]'" })
  citas: CitaVerificada[];

  @Column({ type: "uuid", name: "creado_por", nullable: true })
  creadoPor: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
