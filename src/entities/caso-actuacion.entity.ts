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
