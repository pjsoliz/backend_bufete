import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  JoinColumn,
  CreateDateColumn,
} from "typeorm";
import { Exclude } from "class-transformer";
import { Caso } from "./caso.entity";
import { Usuario } from "./usuario.entity";

@Entity("caso_documentos")
export class CasoDocumento {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Column({ type: "uuid", name: "caso_id" })
  casoId: string;

  @Column({ type: "varchar", length: 255, name: "nombre_archivo" })
  nombreArchivo: string;

  @Column({
    type: "varchar",
    length: 50,
    name: "tipo_documento",
    default: "otro",
  })
  tipoDocumento: string;

  @Column({ type: "varchar", length: 120, name: "mime_type", nullable: true })
  mimeType: string | null;

  @Exclude()
  @Column({ type: "text", name: "ruta_archivo", nullable: true })
  rutaArchivo: string | null;

  @Exclude()
  @Column({ type: "text", name: "texto_extraido", nullable: true })
  textoExtraido: string | null;

  @Exclude()
  @Column({ type: "text", name: "texto_anonimizado", nullable: true })
  textoAnonimizado: string | null;

  @Column({ type: "integer", name: "tamano_bytes", nullable: true })
  tamanoBytes: number | null;

  @Exclude()
  @Column({ type: "varchar", length: 64, name: "hash_sha256", nullable: true })
  hashSha256: string | null;

  @Column({ type: "integer", nullable: true })
  caracteres: number | null;

  @Column({
    type: "varchar",
    length: 20,
    name: "estado_texto",
    default: "pendiente",
  })
  estadoTexto: string;

  @Column({ type: "uuid", name: "creado_por_usuario_id", nullable: true })
  creadoPorUsuarioId: string | null;

  @CreateDateColumn({ name: "created_at" })
  createdAt: Date;

  /** No es columna: se rellena al listar (ver `anonimizaciones`). */
  estadoAnonimizacion?: "sin_anonimizar" | "borrador" | "revisado";

  /** No es columna: se rellena al listar (revisión automática al subir). */
  anonimizacion?: { automatica: boolean; error: string | null };

  @ManyToOne(() => Caso, (caso) => caso.documentos, { onDelete: "CASCADE" })
  @JoinColumn({ name: "caso_id" })
  caso: Caso;

  @ManyToOne(() => Usuario, { nullable: true })
  @JoinColumn({ name: "creado_por_usuario_id" })
  creadoPorUsuario: Usuario | null;
}
