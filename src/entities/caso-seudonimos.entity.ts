import {
  Entity,
  PrimaryColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from "typeorm";
import { Exclude } from "class-transformer";

/** Mapa de seudónimos del caso, siempre cifrado (AES-256-GCM). Nunca sale del servidor. */
@Entity("caso_seudonimos")
export class CasoSeudonimos {
  @PrimaryColumn({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Exclude()
  @Column({ type: "text", name: "mapa_cifrado" })
  mapaCifrado: string;

  @Column({ type: "integer", default: 1 })
  version: number;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
