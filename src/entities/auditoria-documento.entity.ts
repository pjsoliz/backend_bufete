import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from "typeorm";

export type AccionAuditoria =
  | "subir"
  | "ver_texto"
  | "descargar"
  | "eliminar"
  | "anonimizar"
  | "ajustar"
  | "revisar"
  | "ver_anonimizacion"
  | "revision_automatica"
  | "mover";

/** Rastro de accesos a documentos: solo ids, acción y fecha. Sin claves foráneas a documento ni caso: sobrevive al borrado. */
@Entity("auditoria_documentos")
export class AuditoriaDocumento {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "documento_id", nullable: true })
  documentoId: string | null;

  @Column({ type: "uuid", name: "caso_id", nullable: true })
  casoId: string | null;

  @Column({ type: "uuid", name: "usuario_id", nullable: true })
  usuarioId: string | null;

  @Column({ type: "varchar", length: 20 })
  accion: AccionAuditoria;

  /** Versión de la anonimización revisada (solo en la acción `revisar`). */
  @Column({ type: "integer", nullable: true })
  version: number | null;

  @CreateDateColumn({ name: "fecha", type: "timestamp" })
  fecha: Date;
}
