import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from "typeorm";
import { Caso } from "./caso.entity";
import { Usuario } from "./usuario.entity";

@Entity("caso_actuaciones")
export class CasoActuacion {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "varchar", length: 50 })
  tipo: string;

  @Column({ type: "varchar", length: 255 })
  titulo: string;

  @Column({ type: "text", nullable: true })
  descripcion: string | null;

  /** `juzgado`: acto del tribunal; `despacho`: trabajo interno del bufete. */
  @Column({ type: "varchar", length: 20, default: "despacho" })
  ambito: string;

  /** Fecha del acto (YYYY-MM-DD); si es null se usa la de `createdAt` en hora de Bolivia. */
  @Column({ type: "date", nullable: true })
  fecha: string | null;

  /** Etapa del caso en el momento del acto. */
  @Column({ type: "varchar", length: 50, nullable: true })
  etapa: string | null;

  /** En `cambio_etapa`: la etapa de la que venía el caso. */
  @Column({ type: "varchar", length: 50, name: "etapa_anterior", nullable: true })
  etapaAnterior: string | null;

  @Column({ type: "uuid", name: "usuario_id", nullable: true })
  usuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @ManyToOne(() => Caso, (caso) => caso.actuaciones, { onDelete: "CASCADE" })
  @JoinColumn({ name: "caso_id" })
  caso: Caso;

  @ManyToOne(() => Usuario, { nullable: true })
  @JoinColumn({ name: "usuario_id" })
  usuario: Usuario | null;
}
