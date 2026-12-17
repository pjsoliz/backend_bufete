import { join } from "node:path";
import { Worker } from "node:worker_threads";

export const TIEMPO_MAXIMO_EXTRACCION_MS = 30_000;
export const MEMORIA_MAXIMA_WORKER_MB = 256;
export const EXTRACCIONES_SIMULTANEAS = 2;

export type ExtensionDocumento = "pdf" | "docx" | "txt";

/** Semáforo mínimo: como máximo `limite` tareas a la vez, las demás esperan en orden. */
class Semaforo {
  private libres: number;
  private readonly cola: Array<() => void> = [];

  constructor(limite: number) {
    this.libres = limite;
  }

  async adquirir(): Promise<void> {
    if (this.libres > 0) {
      this.libres--;
      return;
    }
    await new Promise<void>((continuar) => this.cola.push(continuar));
  }

  liberar(): void {
    const siguiente = this.cola.shift();
    if (siguiente) siguiente();
    else this.libres++;
  }
}

const semaforo = new Semaforo(EXTRACCIONES_SIMULTANEAS);

interface Mensaje {
  ok: boolean;
  texto?: string;
}

function ejecutarWorker(
  buffer: Buffer,
  extension: ExtensionDocumento,
): Promise<string> {
  return new Promise<string>((resolver, rechazar) => {
    const worker = new Worker(join(__dirname, "extraccion.worker.js"), {
      workerData: { extension, datos: new Uint8Array(buffer) },
      resourceLimits: { maxOldGenerationSizeMb: MEMORIA_MAXIMA_WORKER_MB },
    });
    let terminado = false;
    const terminar = (accion: () => void): void => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      void worker.terminate();
      accion();
    };
    const temporizador = setTimeout(
      () => terminar(() => rechazar(new Error("Tiempo de extracción agotado"))),
      TIEMPO_MAXIMO_EXTRACCION_MS,
    );
    worker.once("message", (mensaje: Mensaje) =>
      terminar(() =>
        mensaje.ok && typeof mensaje.texto === "string"
          ? resolver(mensaje.texto)
          : rechazar(new Error("Fallo la extracción")),
      ),
    );
    worker.once("error", (error) => terminar(() => rechazar(error)));
    worker.once("exit", (codigo) =>
      terminar(() => rechazar(new Error(`El worker terminó (código ${codigo})`))),
    );
  });
}

/** Extrae el texto aislado en un hilo con límites; rechaza si falla, se agota el tiempo o la memoria. */
export async function extraerTextoAislado(
  buffer: Buffer,
  extension: ExtensionDocumento,
): Promise<string> {
  await semaforo.adquirir();
  try {
    return await ejecutarWorker(buffer, extension);
  } finally {
    semaforo.liberar();
  }
}
