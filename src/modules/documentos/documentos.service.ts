import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { mkdir, stat, unlink, writeFile } from "node:fs/promises";
import { basename, dirname, extname, resolve, sep } from "node:path";
import { pipeline } from "node:stream/promises";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import type { Response } from "express";
import { QueryFailedError, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { carpetaDocumentos } from "../../common/utils/almacenamiento-documentos";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { CasoDocumento } from "../../entities/caso-documento.entity";
import { AuditoriaDocumentosService } from "./auditoria-documentos.service";
import { cargarResumenAnonimizacion } from "./estado-anonimizacion";
import { extraerTextoAislado } from "./extractor-texto";
import { validarDocxZip } from "./validar-zip";
import {
  aResumen,
  COLUMNAS_RESUMEN,
  DocumentoResumen,
  DocumentoTexto,
  EstadoTexto,
  UploadDocumentoDto,
} from "./dto/documento.dto";

export const TAMANO_MAXIMO_BYTES = 15 * 1024 * 1024;

type Extension = "pdf" | "docx" | "txt";

const MIME_POR_EXTENSION: Record<Extension, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  txt: "text/plain",
};

const ETIQUETA_TIPO: Record<string, string> = {
  demanda: "Demanda",
  contestacion: "Contestación",
  memorial: "Memorial",
  resolucion: "Resolución",
  sentencia: "Sentencia",
  prueba: "Prueba",
  acta: "Acta",
  otro: "Otro",
};

const MIME_GENERICO = ["", "application/octet-stream"];

const FIRMA_PDF = Buffer.from("%PDF-");
const FIRMA_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

@Injectable()
export class DocumentosService {
  private readonly logger = new Logger(DocumentosService.name);

  constructor(
    @InjectRepository(Caso)
    private readonly casoRepository: Repository<Caso>,
    @InjectRepository(CasoDocumento)
    private readonly documentoRepository: Repository<CasoDocumento>,
    @InjectRepository(CasoActuacion)
    private readonly actuacionRepository: Repository<CasoActuacion>,
    private readonly auditoria: AuditoriaDocumentosService,
  ) {}

  /** Quien necesite limpiar algo propio al borrar un documento (p. ej. el mapa de seudónimos) se registra aquí. */
  private readonly alEliminar: ((casoId: string, documentoId: string) => Promise<void>)[] = [];

  registrarAlEliminar(accion: (casoId: string, documentoId: string) => Promise<void>): void {
    this.alEliminar.push(accion);
  }

  /**
   * Quien deba actuar sobre un documento recién subido y con el texto ya extraído (la anonimización automática, Fase
   * 9) se registra aquí. Un fallo del gancho nunca hace fallar la subida.
   */
  private readonly alSubir: ((casoId: string, documentoId: string, usuarioId: string) => Promise<void>)[] = [];

  registrarAlSubir(accion: (casoId: string, documentoId: string, usuarioId: string) => Promise<void>): void {
    this.alSubir.push(accion);
  }

  /** Carpeta de almacenamiento, fuera del repositorio por defecto. */
  private carpetaBase(): string {
    return carpetaDocumentos();
  }

  /** Ruta absoluta de una clave relativa; rechaza cualquier salida de la carpeta base. */
  private rutaAbsoluta(clave: string): string {
    const base = this.carpetaBase();
    const ruta = resolve(base, clave);
    if (!ruta.startsWith(base + sep)) {
      throw new InternalServerErrorException("Ruta de archivo inválida");
    }
    return ruta;
  }

  /** Un caso ajeno responde 404 para no revelar que existe. */
  async asegurarCaso(casoId: string, alcance: Alcance): Promise<void> {
    const existe = await this.casoRepository.exists({
      where: alcance ? { id: casoId, abogadoId: alcance } : { id: casoId },
    });
    if (!existe) throw new NotFoundException("Caso no encontrado");
  }

  /** Caso y documento deben existir y ser del alcance; si no, 404. Devuelve el documento completo (con texto). */
  async buscarDocumento(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
  ): Promise<CasoDocumento> {
    await this.asegurarCaso(casoId, alcance);
    const doc = await this.documentoRepository.findOne({
      where: { id: documentoId, casoId },
    });
    if (!doc) throw new NotFoundException("Documento no encontrado");
    return doc;
  }

  /** Igual que `buscarDocumento` pero sin leer el texto. */
  async asegurarDocumento(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
  ): Promise<void> {
    await this.asegurarCaso(casoId, alcance);
    const existe = await this.documentoRepository.exists({
      where: { id: documentoId, casoId },
    });
    if (!existe) throw new NotFoundException("Documento no encontrado");
  }

  async subir(
    casoId: string,
    archivo: Express.Multer.File | undefined,
    dto: UploadDocumentoDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<DocumentoResumen> {
    await this.asegurarCaso(casoId, alcance);
    if (!archivo || !archivo.buffer) {
      throw new BadRequestException("Falta el archivo (campo «archivo»)");
    }
    const extension = this.validarTipo(archivo);
    const buffer = archivo.buffer;
    const hash = createHash("sha256").update(buffer).digest("hex");

    const repetido = await this.documentoRepository.exists({
      where: { casoId, hashSha256: hash },
    });
    if (repetido) {
      throw new ConflictException("Este archivo ya está subido en el caso");
    }

    const { texto, estado } = await this.extraerTexto(buffer, extension);

    const clave = `${casoId}/${randomUUID()}.${extension}`;
    const ruta = this.rutaAbsoluta(clave);
    await mkdir(dirname(ruta), { recursive: true });
    await writeFile(ruta, buffer, { flag: "wx" });

    let guardado: CasoDocumento;
    try {
      guardado = await this.documentoRepository.save(
        this.documentoRepository.create({
          casoId,
          nombreArchivo: this.nombreSeguro(archivo.originalname, extension),
          tipoDocumento: dto.tipoDocumento ?? "otro",
          mimeType: MIME_POR_EXTENSION[extension],
          rutaArchivo: clave,
          tamanoBytes: buffer.length,
          hashSha256: hash,
          textoExtraido: texto || null,
          caracteres: texto.length,
          estadoTexto: estado,
          creadoPorUsuarioId: usuarioId,
        }),
      );
    } catch (error) {
      await unlink(ruta).catch(() => undefined);
      if (this.esViolacionUnica(error)) {
        throw new ConflictException("Este archivo ya está subido en el caso");
      }
      throw error;
    }

    try {
      await this.actuacionRepository.save(
        this.actuacionRepository.create({
          casoId,
          tipo: "documento",
          titulo: "Documento añadido",
          descripcion: `Documento (${ETIQUETA_TIPO[guardado.tipoDocumento] ?? "Otro"}) agregado`,
          usuarioId,
        }),
      );
    } catch {
      this.logger.warn(
        `No se pudo registrar la actuación del documento ${guardado.id} del caso ${casoId}`,
      );
    }
    try {
      await this.auditoria.registrar("subir", {
        documentoId: guardado.id,
        casoId,
        usuarioId,
      });
    } catch {
      this.logger.warn(`No se pudo auditar la subida del documento ${guardado.id}`);
    }
    this.logger.log(
      `Documento ${guardado.id} subido al caso ${casoId} por el usuario ${usuarioId} (estado ${estado})`,
    );
    // Anonimización automática: solo con texto extraído; si algo falla el documento queda sin anonimizar.
    // Se hace en segundo plano: la subida responde enseguida y el frontend sondea el estado del documento.
    if (estado === "extraido" && this.alSubir.length > 0) {
      void this.anonimizarEnSegundoPlano(casoId, guardado.id, usuarioId);
    }
    return aResumen(guardado, "sin_anonimizar", false, null);
  }

  /**
   * Relanza en segundo plano la anonimización automática de documentos que cambiaron de caso (mismos ganchos y reglas
   * que al subir). Solo los de texto extraído; el resto queda sin anonimizar.
   */
  relanzarAnonimizacion(casoId: string, documentoIds: string[], usuarioId: string): void {
    void this.relanzarEnSegundoPlano(casoId, documentoIds, usuarioId);
  }

  private async relanzarEnSegundoPlano(casoId: string, documentoIds: string[], usuarioId: string): Promise<void> {
    try {
      const filas: { id: string }[] = await this.documentoRepository.query(
        `SELECT id FROM caso_documentos WHERE id = ANY($1::uuid[]) AND caso_id = $2 AND estado_texto = 'extraido'`,
        [documentoIds, casoId],
      );
      const ids = filas.map((f) => f.id);
      if (ids.length === 0) return;
      // Se limpia el error previo; si no hay ganchos (o luego falta la clave) queda un error visible en el documento.
      await this.documentoRepository.query(
        "UPDATE caso_documentos SET error_anonimizacion = $2 WHERE id = ANY($1::uuid[])",
        [ids, this.alSubir.length === 0 ? "sin_anonimizacion_automatica" : null],
      );
      if (this.alSubir.length === 0) return;
      // Uno tras otro: cada anonimización bloquea el mapa del caso.
      for (const id of ids) await this.anonimizarEnSegundoPlano(casoId, id, usuarioId);
    } catch (error) {
      this.logger.warn(`No se pudo relanzar la anonimización de documentos movidos (${error instanceof Error ? error.name : "error"})`);
    }
  }

  /** Ejecuta los ganchos de subida; si falla, deja el nombre del error en el documento (visible en `anonimizacion.error`). */
  private async anonimizarEnSegundoPlano(casoId: string, documentoId: string, usuarioId: string): Promise<void> {
    let fallo: string | null = null;
    for (const accion of this.alSubir) {
      try {
        await accion(casoId, documentoId, usuarioId);
      } catch (error) {
        fallo = (error instanceof Error ? error.name : "error").slice(0, 60);
        this.logger.warn(`No se pudo anonimizar automáticamente el documento ${documentoId} (${fallo})`);
      }
    }
    if (fallo) {
      try {
        await this.documentoRepository.query("UPDATE caso_documentos SET error_anonimizacion = $2 WHERE id = $1", [documentoId, fallo]);
      } catch {
        this.logger.warn(`No se pudo registrar el error de anonimización del documento ${documentoId}`);
      }
    }
  }

  async listar(casoId: string, alcance: Alcance): Promise<DocumentoResumen[]> {
    await this.asegurarCaso(casoId, alcance);
    const docs = await this.documentoRepository.find({
      select: [...COLUMNAS_RESUMEN],
      where: { casoId },
      order: { createdAt: "DESC" },
    });
    const estados = await cargarResumenAnonimizacion(
      this.documentoRepository.manager,
      docs.map((d) => d.id),
    );
    return docs.map((d) => {
      const resumen = estados.get(d.id);
      return aResumen(d, resumen?.estado ?? "sin_anonimizar", resumen?.automatica ?? false, resumen?.error ?? null);
    });
  }

  async texto(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<DocumentoTexto> {
    const doc = await this.buscarDocumento(casoId, documentoId, alcance);
    await this.auditoria.registrar("ver_texto", {
      documentoId: doc.id,
      casoId,
      usuarioId,
    });
    this.logger.log(
      `Texto del documento ${doc.id} leído por el usuario ${usuarioId}`,
    );
    return {
      id: doc.id,
      estadoTexto: doc.estadoTexto,
      caracteres: doc.caracteres,
      texto: doc.textoExtraido,
    };
  }

  async enviarArchivo(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
    usuarioId: string,
    res: Response,
  ): Promise<void> {
    const doc = await this.buscarDocumento(casoId, documentoId, alcance);
    if (!doc.rutaArchivo) throw new NotFoundException("Archivo no disponible");
    const ruta = this.rutaAbsoluta(doc.rutaArchivo);
    const info = await stat(ruta).catch(() => null);
    if (!info?.isFile()) throw new NotFoundException("Archivo no disponible");

    await this.auditoria.registrar("descargar", {
      documentoId: doc.id,
      casoId,
      usuarioId,
    });
    this.logger.log(
      `Archivo del documento ${doc.id} descargado por el usuario ${usuarioId}`,
    );
    res.setHeader("Content-Type", doc.mimeType || "application/octet-stream");
    res.setHeader("Content-Length", String(info.size));
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Disposition", this.contentDisposition(doc.nombreArchivo));
    try {
      await pipeline(createReadStream(ruta), res);
    } catch {
      this.logger.warn(`Descarga interrumpida del documento ${doc.id}`);
      res.destroy();
    }
  }

  async eliminar(
    casoId: string,
    documentoId: string,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<{ message: string }> {
    const doc = await this.buscarDocumento(casoId, documentoId, alcance);
    const nombre = doc.nombreArchivo;
    const clave = doc.rutaArchivo;
    await this.documentoRepository.delete(doc.id);
    for (const accion of this.alEliminar) {
      try {
        await accion(casoId, doc.id);
      } catch {
        this.logger.warn(`No se pudo limpiar el rastro del documento ${doc.id}`);
      }
    }
    if (clave) {
      await unlink(this.rutaAbsoluta(clave)).catch((error: NodeJS.ErrnoException) => {
        if (error.code !== "ENOENT") {
          this.logger.warn(`No se pudo borrar el archivo del documento ${doc.id}`);
        }
      });
    }
    await this.actuacionRepository.save(
      this.actuacionRepository.create({
        casoId,
        tipo: "documento",
        titulo: "Documento eliminado",
        descripcion: nombre,
        usuarioId,
      }),
    );
    try {
      await this.auditoria.registrar("eliminar", {
        documentoId: doc.id,
        casoId,
        usuarioId,
      });
    } catch {
      this.logger.warn(`No se pudo auditar el borrado del documento ${doc.id}`);
    }
    this.logger.log(
      `Documento ${doc.id} eliminado del caso ${casoId} por el usuario ${usuarioId}`,
    );
    return { message: "Documento eliminado exitosamente" };
  }

  /** Extensión + MIME + firma del contenido. Devuelve la extensión validada. */
  private validarTipo(archivo: Express.Multer.File): Extension {
    const ext = extname(archivo.originalname || "")
      .slice(1)
      .toLowerCase();
    if (ext !== "pdf" && ext !== "docx" && ext !== "txt") {
      throw new BadRequestException("Solo se admiten archivos PDF, DOCX o TXT");
    }
    const mime = (archivo.mimetype || "").split(";")[0].trim().toLowerCase();
    if (mime !== MIME_POR_EXTENSION[ext] && !MIME_GENERICO.includes(mime)) {
      throw new BadRequestException(
        "El tipo del archivo no coincide con su extensión",
      );
    }
    const buffer = archivo.buffer;
    if (buffer.length === 0) {
      throw new BadRequestException("El archivo está vacío");
    }
    const firmaValida =
      ext === "pdf"
        ? buffer.subarray(0, FIRMA_PDF.length).equals(FIRMA_PDF)
        : ext === "docx"
          ? buffer.subarray(0, FIRMA_ZIP.length).equals(FIRMA_ZIP)
          : this.esUtf8Valido(buffer);
    if (!firmaValida) {
      throw new BadRequestException(
        "El contenido del archivo no corresponde a su tipo",
      );
    }
    if (ext === "docx") {
      const problema = validarDocxZip(buffer);
      if (problema) throw new BadRequestException(problema);
    }
    return ext;
  }

  private esUtf8Valido(buffer: Buffer): boolean {
    try {
      new TextDecoder("utf-8", { fatal: true }).decode(buffer);
      return !buffer.includes(0);
    } catch {
      return false;
    }
  }

  private async extraerTexto(
    buffer: Buffer,
    extension: Extension,
  ): Promise<{ texto: string; estado: EstadoTexto }> {
    try {
      const bruto = await extraerTextoAislado(buffer, extension);
      // PostgreSQL no admite el carácter NUL en columnas de texto.
      const texto = bruto.replace(/\u0000/g, "").replace(/^﻿/, "").trim();
      return { texto, estado: texto ? "extraido" : "sin_texto" };
    } catch {
      this.logger.warn("Fallo la extracción de texto de un documento subido");
      return { texto: "", estado: "error" };
    }
  }

  /** Nombre mostrado: sin rutas ni caracteres de control; nunca forma parte de la ruta en disco. */
  private nombreSeguro(original: string, extension: Extension): string {
    // multer entrega el nombre decodificado como latin1: se recupera el UTF-8.
    const utf8 = Buffer.from(original || "", "latin1").toString("utf8");
    const base = basename(utf8.replace(/\\/g, "/"))
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001F\u007F"]/g, "")
      .trim();
    const nombre = base || `documento.${extension}`;
    return nombre.length > 255 ? nombre.slice(-255) : nombre;
  }

  private contentDisposition(nombre: string): string {
    const codificado = encodeURIComponent(nombre).replace(
      /['()*]/g,
      (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
    );
    const ascii = nombre.replace(/[^\x20-\x7E]/g, "_").replace(/[\\"]/g, "_");
    return `attachment; filename="${ascii}"; filename*=UTF-8''${codificado}`;
  }

  private esViolacionUnica(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string } | undefined)?.code === "23505"
    );
  }
}
