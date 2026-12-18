import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  OneToOne,
  JoinColumn,
  CreateDateColumn,
  UpdateDateColumn,
} from "typeorm";
import { CasoDocumento } from "./caso-documento.entity";

export type EstadoAnonimizacionFila = "borrador" | "revisado";

/** Versión anonimizada de un documento. `entidades` y `ajustes` solo llevan posiciones, categoría y seudónimo. */
@Entity("anonimizaciones")
export class Anonimizacion {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "documento_id", unique: true })
  documentoId: string;

  @Column({ type: "text", name: "texto_anonimo" })
  textoAnonimo: string;

  @Column({ type: "jsonb", default: () => "'[]'" })
  entidades: { inicio: number; fin: number; categoria: string; seudonimo: string }[];

  @Column({ type: "jsonb", default: () => `'{"agregar": [], "quitar": []}'` })
  ajustes: {
    agregar: { inicio: number; fin: number; categoria: string }[];
    quitar: { inicio: number; fin: number }[];
  };

  @Column({ type: "jsonb", default: () => "'{}'" })
  cobertura: Record<string, number>;

  @Column({ type: "varchar", length: 20, default: "borrador" })
  estado: EstadoAnonimizacionFila;

  @Column({ type: "integer", default: 1 })
  version: number;

  /** Versión del mapa de seudónimos del caso con que se generó este documento. */
  @Column({ type: "integer", name: "version_mapa", default: 0 })
  versionMapa: number;

  /** TRUE si el documento se marcó como revisado solo (sin riesgos residuales) al subirlo. */
  @Column({ type: "boolean", name: "revision_automatica", default: false })
  revisionAutomatica: boolean;

  @Column({ type: "uuid", name: "revisado_por_usuario_id", nullable: true })
  revisadoPorUsuarioId: string | null;

  @Column({ type: "timestamp", name: "revisado_en", nullable: true })
  revisadoEn: Date | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;

  @OneToOne(() => CasoDocumento, { onDelete: "CASCADE" })
  @JoinColumn({ name: "documento_id" })
  documento: CasoDocumento;
}
