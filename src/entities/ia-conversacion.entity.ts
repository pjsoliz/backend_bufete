import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from "typeorm";

/**
 * Conversación del módulo Agente. Pertenece a un abogado y, opcionalmente, a un caso. El `titulo` vive solo en el
 * servidor y NUNCA se envía a la IA. `seudonimosEnviados`: los seudónimos que salieron hacia la IA (texto del abogado
 * y documentos): solo esos se rehidratan al responder al dueño.
 */
@Entity("ia_conversaciones")
export class IaConversacion {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "abogado_id" })
  abogadoId: string;

  @Column({ type: "uuid", name: "caso_id", nullable: true })
  casoId: string | null;

  @Column({ type: "varchar", length: 120 })
  titulo: string;

  @Column({ type: "varchar", length: 30, nullable: true })
  especialidad: string | null;

  @Column({ type: "text", array: true, name: "seudonimos_enviados", default: () => "'{}'" })
  seudonimosEnviados: string[];

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
