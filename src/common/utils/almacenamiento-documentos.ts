import { Logger } from "@nestjs/common";
import { rm } from "node:fs/promises";
import { resolve, sep } from "node:path";

const logger = new Logger("AlmacenamientoDocumentos");
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Carpeta de los archivos de documentos, fuera del repositorio por defecto:
 * `almacenamiento/documentos` hermana del repo backend (se calcula desde este archivo;
 * `src/` y `dist/` están a la misma profundidad).
 */
export function carpetaDocumentos(): string {
  return resolve(
    process.env.DOCUMENTOS_DIR ||
      resolve(__dirname, "..", "..", "..", "..", "almacenamiento", "documentos"),
  );
}

/**
 * Borra del disco las carpetas `<casoId>/` de casos ya eliminados de la base
 * (la base borra las filas de documentos en cascada, pero no los archivos).
 */
export async function borrarArchivosDeCasos(casoIds: string[]): Promise<void> {
  const base = carpetaDocumentos();
  for (const casoId of casoIds) {
    if (!UUID.test(casoId)) continue;
    const carpeta = resolve(base, casoId);
    if (!carpeta.startsWith(base + sep)) continue;
    await rm(carpeta, { recursive: true, force: true }).catch(() =>
      logger.warn(`No se pudieron borrar los archivos del caso ${casoId}`),
    );
  }
}
