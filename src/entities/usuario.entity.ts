import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from "typeorm";
import { Cita } from "./cita.entity";
import { Exclude } from "class-transformer";

@Entity("usuarios")
export class Usuario {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", length: 255, name: "nombre_completo" })
  nombreCompleto: string;

  @Column({ type: "varchar", length: 255, unique: true })
  email: string;

  @Column({ type: "varchar", length: 255 })
  @Exclude() // No exponer el password en las respuestas
  password: string;

  @Column({ type: "varchar", length: 20, default: "abogado" })
  rol: string; // 'admin' o 'abogado'

  @Column({ type: "boolean", default: true })
  activo: boolean;

  /** Versión de sesión: va dentro del JWT; al cambiar la contraseña se incrementa y los tokens anteriores dejan de valer. */
  @Column({ type: "int", name: "token_version", default: 0 })
  @Exclude()
  tokenVersion: number;

  /** Huella (SHA-256) del enlace de acceso de un solo uso; null si no hay ninguno pendiente. */
  @Column({ type: "varchar", length: 255, name: "reset_password_token", nullable: true, select: false })
  @Exclude()
  enlaceHuella: string | null;

  @Column({ type: "timestamp", name: "reset_password_expires", nullable: true, select: false })
  @Exclude()
  enlaceCaduca: Date | null;

  @Column({ type: "timestamp", name: "ultimo_acceso", nullable: true })
  ultimoAcceso: Date;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;

  // Relaciones
  @OneToMany(() => Cita, (cita) => cita.creadoPorUsuario)
  citasCreadas: Cita[];

  @OneToMany(() => Cita, (cita) => cita.canceladaPorUsuario)
  citasCanceladas: Cita[];
}
