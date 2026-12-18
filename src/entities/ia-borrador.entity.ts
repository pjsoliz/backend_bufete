import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn, UpdateDateColumn } from "typeorm";

export type EstadoBorrador = "borrador" | "aprobado" | "descartado";
export type EstadoCita = "verificada" | "no_verificada" | "derogada";

/** Cita legal con el resultado del verificador contra el corpus cargado. */
export interface CitaVerificada {
  /** Forma normalizada de la cita: «Art. 210 de la Ley 603». */
  cita: string;
  norma: string;
  articulo: string;
  estado: EstadoCita;
  /** Para `no_verificada`: formato_no_reconocido | norma_no_encontrada | articulo_no_encontrado. */
  motivo: string | null;
  fuente: string | null;
}

/**
 * Versión de un borrador de escrito.
 * - `contenidoAnonimo`, `informeContraparte` y `evaluacionJuez` vienen de la IA y se guardan ANONIMIZADOS.
 * - `contenidoEditado` es el texto REAL del abogado (con datos personales). Vive solo en el servidor y NINGUNA ruta
 *   de IA lo lee: ni el orquestador, ni la cola, ni los prompts. Solo `BorradoresService` lo toca, para mostrarlo al
 *   abogado del caso y exportarlo a Word.
 */
@Entity("ia_borradores")
export class IaBorrador {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "uuid", name: "flujo_id" })
  flujoId: string;

  @Column({ type: "integer" })
  version: number;

  @Column({ type: "jsonb", name: "contenido_anonimo" })
  contenidoAnonimo: unknown;

  @Column({ type: "jsonb", name: "informe_contraparte", nullable: true })
  informeContraparte: unknown;

  @Column({ type: "jsonb", name: "evaluacion_juez", nullable: true })
  evaluacionJuez: unknown;

  @Column({ type: "jsonb", default: () => "'[]'" })
  citas: CitaVerificada[];

  /** TEXTO REAL del abogado, con datos personales. NUNCA se envía a la IA ni lo lee ninguna ruta de IA (ver el comentario de la clase). */
  @Column({ type: "text", name: "contenido_editado", nullable: true })
  contenidoEditado: string | null;

  @Column({ type: "varchar", length: 20, default: "borrador" })
  estado: EstadoBorrador;

  @Column({ type: "uuid", name: "aprobado_por", nullable: true })
  aprobadoPor: string | null;

  @Column({ type: "timestamptz", name: "aprobado_en", nullable: true })
  aprobadoEn: Date | null;

  @Column({ type: "uuid", name: "creado_por", nullable: true })
  creadoPor: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  @UpdateDateColumn({ name: "updated_at" })
  updatedAt: Date;
}
