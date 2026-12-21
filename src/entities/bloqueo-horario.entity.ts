import { Column, CreateDateColumn, Entity, Index, JoinColumn, ManyToOne, PrimaryGeneratedColumn } from "typeorm";
import { Abogado } from "./abogado.entity";

/**
 * Horario que el abogado marca como no disponible. De `fechaInicio` a `fechaFin` (ambas incluidas); sin horas cubre
 * todo el día, con horas cubre [horaInicio, horaFin) en cada día del rango. Ver migrations/016_bloqueos.sql.
 */
@Entity("bloqueos_horario")
@Index("idx_bloqueos_horario_abogado_fechas", ["abogadoId", "fechaInicio", "fechaFin"])
export class BloqueoHorario {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "abogado_id" })
  abogadoId: string;

  @Column({ type: "date", name: "fecha_inicio" })
  fechaInicio: string;

  @Column({ type: "date", name: "fecha_fin" })
  fechaFin: string;

  /** `HH:mm:ss` tal como lo devuelve la base; null si el bloqueo es de todo el día. */
  @Column({ type: "time", name: "hora_inicio", nullable: true })
  horaInicio: string | null;

  @Column({ type: "time", name: "hora_fin", nullable: true })
  horaFin: string | null;

  @Column({ type: "varchar", length: 120, nullable: true })
  motivo: string | null;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @ManyToOne(() => Abogado, { onDelete: "CASCADE" })
  @JoinColumn({ name: "abogado_id" })
  abogado: Abogado;
}
