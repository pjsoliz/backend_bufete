import "./bloquear-canvas";
import { parentPort, workerData } from "node:worker_threads";
import * as mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

/** Se ejecuta dentro de un `worker_threads.Worker` con límite de memoria y de tiempo. */
export const MAX_PAGINAS_PDF = 300;

interface Entrada {
  extension: "pdf" | "docx" | "txt";
  datos: Uint8Array;
}

async function extraer({ extension, datos }: Entrada): Promise<string> {
  if (extension === "txt") {
    return new TextDecoder("utf-8", { ignoreBOM: false }).decode(datos);
  }
  if (extension === "docx") {
    return (await mammoth.extractRawText({ buffer: Buffer.from(datos) })).value;
  }
  const parser = new PDFParse({ data: datos });
  try {
    // `text` añade marcadores de página («-- 1 of 2 --»): se une el texto por página.
    const resultado = await parser.getText({ first: MAX_PAGINAS_PDF });
    return resultado.pages.map((pagina) => pagina.text).join("\n");
  } finally {
    await parser.destroy();
  }
}

extraer(workerData as Entrada)
  .then((texto) => parentPort?.postMessage({ ok: true, texto }))
  .catch(() => parentPort?.postMessage({ ok: false }));
