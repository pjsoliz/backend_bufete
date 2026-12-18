import { Entity, PrimaryGeneratedColumn, Column } from "typeorm";

/** Rastro de uso de la IA: ids, agente, versión, huella y cifras. Nunca contenido ni datos personales. */
@Entity("ia_auditoria")
export class IaAuditoria {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "tarea_id", nullable: true })
  tareaId: string | null;

  @Column({ type: "uuid", name: "usuario_id", nullable: true })
  usuarioId: string | null;

  @Column({ type: "uuid", name: "caso_id", nullable: true })
  casoId: string | null;

  @Column({ type: "varchar", length: 40 })
  agente: string;

  @Column({ type: "varchar", length: 40 })
  proveedor: string;

  @Column({ type: "varchar", length: 80, nullable: true })
  modelo: string | null;

  @Column({ type: "varchar", length: 20, name: "prompt_version", nullable: true })
  promptVersion: string | null;

  @Column({ type: "varchar", length: 64, name: "huella_prompt", nullable: true })
  huellaPrompt: string | null;

  @Column({ type: "integer", name: "tokens_entrada", default: 0 })
  tokensEntrada: number;

  @Column({ type: "integer", name: "tokens_salida", default: 0 })
  tokensSalida: number;

  @Column({ type: "integer", name: "duracion_ms", default: 0 })
  duracionMs: number;

  /** `ok` o el código del error (documento_no_revisado, tope_diario, error_proveedor...). */
  @Column({ type: "varchar", length: 40 })
  resultado: string;

  /** Id del recurso al que se refiere la acción (flujo, borrador...). Nunca contenido. */
  @Column({ type: "uuid", name: "referencia_id", nullable: true })
  referenciaId: string | null;

  @Column({ type: "timestamptz", default: () => "CURRENT_TIMESTAMP" })
  fecha: Date;
}
