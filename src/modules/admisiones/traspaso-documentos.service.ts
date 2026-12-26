import { constants as fsConstants } from "node:fs";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { basename, dirname, resolve, sep } from "node:path";
import { BadRequestException, Injectable, Logger } from "@nestjs/common";
import { EntityManager } from "typeorm";
import { carpetaDocumentos } from "../../common/utils/almacenamiento-documentos";
import { AuditoriaDocumento } from "../../entities/auditoria-documento.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";

/** Traspaso de los documentos de una admisión a un caso: archivos, filas y rastro, dentro de la transacción de quien llama. */
@Injectable()
export class TraspasoDocumentosService {
  private readonly logger = new Logger(TraspasoDocumentosService.name);

  /**
   * Pasa los documentos de la admisión al caso `destino`: copia cada archivo a la carpeta del caso (la copia se borra si
   * la transacción falla), cambia el caso y la ruta del documento y descarta su anonimización (el mapa de seudónimos es
   * del caso de origen y desaparece con él). Un documento con el mismo archivo ya presente en el caso no se pasa (se
   * descarta con la admisión). Deja una actuación sin datos personales en el caso.
   */
  async pasarDocumentos(
    em: EntityManager,
    admisionId: string,
    destinoId: string,
    usuarioId: string,
    copiados: string[],
  ): Promise<{ movidos: number; repetidos: number; ids: string[] }> {
    const docs: { id: string; ruta: string | null; hash: string | null }[] = await em.query(
      `SELECT id, ruta_archivo AS ruta, hash_sha256 AS hash FROM caso_documentos WHERE caso_id = $1 ORDER BY created_at`,
      [admisionId],
    );
    const existentes: { hash: string | null }[] = await em.query(
      `SELECT hash_sha256 AS hash FROM caso_documentos WHERE caso_id = $1`,
      [destinoId],
    );
    const hashes = new Set(existentes.map((e) => e.hash).filter((h): h is string => !!h));
    let movidos = 0;
    let repetidos = 0;
    const ids: string[] = [];
    const repetidosIds: string[] = [];
    for (const doc of docs) {
      if (doc.hash && hashes.has(doc.hash)) {
        repetidos++;
        repetidosIds.push(doc.id);
        continue;
      }
      let clave: string | null = null;
      if (doc.ruta) {
        clave = `${destinoId}/${basename(doc.ruta)}`;
        const origen = this.rutaDeClave(doc.ruta);
        const copia = this.rutaDeClave(clave);
        await mkdir(dirname(copia), { recursive: true });
        try {
          // COPYFILE_EXCL: nunca se pisa un archivo que ya exista (y por eso solo se anota para limpiar lo copiado aquí).
          await copyFile(origen, copia, fsConstants.COPYFILE_EXCL);
          copiados.push(copia);
        } catch (error) {
          // Sin archivo en disco el documento ya era «no disponible»: se pasa igual y se avisa sin contenido.
          if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
          this.logger.warn(`El archivo del documento ${doc.id} no estaba en disco al pasarlo a un caso`);
        }
      }
      await em.query(`UPDATE caso_documentos SET caso_id = $1, ruta_archivo = $2 WHERE id = $3`, [destinoId, clave, doc.id]);
      await em.query(`DELETE FROM anonimizaciones WHERE documento_id = $1`, [doc.id]);
      if (doc.hash) hashes.add(doc.hash);
      ids.push(doc.id);
      movidos++;
    }
    await this.auditarDocumentos(em, "mover", ids, destinoId, usuarioId);
    await this.auditarDocumentos(em, "eliminar", repetidosIds, admisionId, usuarioId);
    if (movidos > 0) {
      await em.getRepository(CasoActuacion).save(
        em.getRepository(CasoActuacion).create({
          casoId: destinoId,
          tipo: "documento",
          titulo: "Documentos agregados desde una admisión",
          descripcion: `${movidos} documento(s) pasaron a este caso desde una admisión confirmada por el abogado. Se anonimizan de nuevo en segundo plano; revisa su estado.`,
          usuarioId,
        }),
      );
    }
    return { movidos, repetidos, ids };
  }

  /** Rastro en `auditoria_documentos` (solo ids, acción y usuario), dentro de la transacción. */
  async auditarDocumentos(
    em: EntityManager,
    accion: "mover" | "eliminar",
    documentoIds: string[],
    casoId: string,
    usuarioId: string,
  ): Promise<void> {
    for (const documentoId of documentoIds) {
      await em.getRepository(AuditoriaDocumento).insert({ accion, documentoId, casoId, usuarioId, version: null });
    }
  }

  /** Ruta absoluta de una clave de archivo; rechaza cualquier salida de la carpeta de documentos. */
  private rutaDeClave(clave: string): string {
    const base = carpetaDocumentos();
    const ruta = resolve(base, clave);
    if (!ruta.startsWith(base + sep)) throw new BadRequestException("Ruta de archivo inválida");
    return ruta;
  }

  async borrarCopias(rutas: string[]): Promise<void> {
    for (const ruta of rutas) {
      await rm(ruta, { force: true }).catch(() => this.logger.warn("No se pudo borrar una copia de archivo temporal"));
    }
  }
}
