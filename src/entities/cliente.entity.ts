import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from "typeorm";
import { Cita } from "./cita.entity";

@Entity("clientes")
export class Cliente {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", length: 255, name: "nombre_completo" })
  nombreCompleto: string;

  @Column({ type: "varchar", length: 20, nullable: true })
  telefono: string;

  @Column({ type: "varchar", length: 255, nullable: true })
  email: string;

  @Column({ type: "varchar", length: 20, nullable: true })
  plataforma: string; // 'telegram', 'whatsapp', 'panel_web'

  @Column({
    type: "varchar",
    length: 100,
    name: "user_id_plataforma",
    nullable: true,
  })
  userIdPlataforma: string;

  /** Cédula de identidad (dato personal: el motor de anonimización y el escáner la conocen). */
  @Column({ type: "varchar", length: 20, nullable: true })
  ci: string | null;

  /** Extensión de la CI: LP, CB, SC, OR, PT, CH, TJ, BE o PD. */
  @Column({ type: "varchar", length: 5, name: "ci_extension", nullable: true })
  ciExtension: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  direccion: string | null;

  /** `YYYY-MM-DD`. */
  @Column({ type: "date", name: "fecha_nacimiento", nullable: true })
  fechaNacimiento: string | null;

  /** soltero, casado, divorciado, viudo o union_libre. */
  @Column({ type: "varchar", length: 20, name: "estado_civil", nullable: true })
  estadoCivil: string | null;

  @Column({ type: "varchar", length: 100, nullable: true })
  ocupacion: string | null;

  /**
   * Notas internas: solo las ve el abogado responsable (y el admin). `select: false`: no salen cuando el cliente viaja
   * dentro de otra respuesta (citas, casos); `ClientesService` las pide a propósito.
   */
  @Column({ type: "text", nullable: true, select: false })
  notas: string | null;

  /** Abogado responsable: solo él (y el admin) ven al cliente. */
  @Column({ type: "uuid", name: "abogado_id", nullable: true })
  abogadoId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;

  // Relaciones
  @OneToMany(() => Cita, (cita) => cita.cliente)
  citas: Cita[];
}
