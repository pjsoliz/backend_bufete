import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from "typeorm";
import { Cliente } from "./cliente.entity";
import { Abogado } from "./abogado.entity";
import { AreaDerecho } from "./area-derecho.entity";
import { Cita } from "./cita.entity";
import { Usuario } from "./usuario.entity";
import { CasoDocumento } from "./caso-documento.entity";
import { CasoActuacion } from "./caso-actuacion.entity";

@Entity("casos")
export class Caso {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "varchar", length: 50, name: "codigo_caso", unique: true })
  codigoCaso: string;

  @Column({ type: "varchar", length: 255 })
  titulo: string;

  @Column({ type: "text", nullable: true })
  descripcion: string | null;

  /** NULL solo mientras el caso es una admisión (estado `admision`). */
  @Column({ type: "uuid", name: "cliente_id", nullable: true })
  clienteId: string | null;

  @Column({ type: "uuid", name: "abogado_id" })
  abogadoId: string;

  @Column({ type: "uuid", name: "area_derecho_id", nullable: true })
  areaDerechoId: string | null;

  @Column({ type: "uuid", name: "cita_origen_id", nullable: true })
  citaOrigenId: string | null;

  @Column({ type: "varchar", length: 50, default: "en_evaluacion" })
  estado: string;

  @Column({
    type: "varchar",
    length: 100,
    name: "etapa_procesal",
    default: "inicio",
  })
  etapaProcesal: string;

  @Column({ type: "varchar", length: 100, nullable: true })
  nurej: string | null;

  @Column({ type: "varchar", length: 255, nullable: true })
  juzgado: string | null;

  @Column({ type: "date", name: "fecha_inicio" })
  fechaInicio: string;

  @Column({
    type: "date",
    name: "fecha_proximo_vencimiento",
    nullable: true,
  })
  fechaProximoVencimiento: string | null;

  /** Día (hora de Bolivia) en que el caso pasó a cerrado o archivado; null mientras está abierto. */
  @Column({ type: "date", name: "fecha_cierre", nullable: true })
  fechaCierre: string | null;

  /** Cuándo se registró que el cliente autoriza usar IA en el caso; null = sin autorización. */
  @Column({ type: "timestamp", name: "ia_consentimiento_en", nullable: true })
  iaConsentimientoEn: Date | null;

  @Column({ type: "uuid", name: "ia_consentimiento_por", nullable: true, select: false })
  iaConsentimientoPor: string | null;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;

  @ManyToOne(() => Cliente, { nullable: true })
  @JoinColumn({ name: "cliente_id" })
  cliente: Cliente | null;

  @ManyToOne(() => Abogado)
  @JoinColumn({ name: "abogado_id" })
  abogado: Abogado;

  @ManyToOne(() => AreaDerecho, { nullable: true })
  @JoinColumn({ name: "area_derecho_id" })
  areaDerecho: AreaDerecho | null;

  @ManyToOne(() => Cita, { nullable: true })
  @JoinColumn({ name: "cita_origen_id" })
  citaOrigen: Cita | null;

  @ManyToOne(() => Usuario, { nullable: true })
  @JoinColumn({ name: "creado_por_usuario_id" })
  creadoPorUsuario: Usuario | null;

  @OneToMany(() => CasoDocumento, (doc) => doc.caso)
  documentos: CasoDocumento[];

  @OneToMany(() => CasoActuacion, (act) => act.caso)
  actuaciones: CasoActuacion[];
}
