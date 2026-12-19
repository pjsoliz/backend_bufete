import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from "typeorm";
import { CitaVerificada } from "./ia-borrador.entity";

export type RolMensaje = "abogado" | "asistente" | "accion";
export type EstadoMensaje = "listo" | "procesando" | "fallido";
export type TipoReferencia = "analisis" | "flujo" | "borrador" | "admision" | "revision";

/**
 * Mensaje de una conversación. Todo es texto ANÓNIMO: del abogado solo se guarda `textoAnonimo` (el original no se
 * guarda) y del asistente `contenido` (la salida del especialista). Se rehidrata solo al responder al dueño.
 */
@Entity("ia_mensajes")
export class IaMensaje {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "conversacion_id" })
  conversacionId: string;

  @Column({ type: "varchar", length: 12 })
  rol: RolMensaje;

  @Column({ type: "text", name: "texto_anonimo", nullable: true })
  textoAnonimo: string | null;

  @Column({ type: "jsonb", nullable: true })
  contenido: unknown;

  @Column({ type: "jsonb", nullable: true })
  citas: CitaVerificada[] | null;

  @Column({ type: "varchar", length: 30, nullable: true })
  especialidad: string | null;

  @Column({ type: "varchar", length: 12, default: "listo" })
  estado: EstadoMensaje;

  @Column({ type: "varchar", length: 40, name: "error_codigo", nullable: true })
  errorCodigo: string | null;

  @Column({ type: "uuid", name: "tarea_id", nullable: true })
  tareaId: string | null;

  @Column({ type: "varchar", length: 12, name: "referencia_tipo", nullable: true })
  referenciaTipo: TipoReferencia | null;

  @Column({ type: "uuid", name: "referencia_id", nullable: true })
  referenciaId: string | null;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;
}
