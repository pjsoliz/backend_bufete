import { join } from "node:path";
import { Worker } from "node:worker_threads";
import type { MensajeWorker } from "./anonimizar.worker";
import { EntradaMotor, SalidaMotor } from "./tipos";

export const TIEMPO_MAXIMO_ANONIMIZACION_MS = 20_000;
export const MEMORIA_MAXIMA_WORKER_MB = 512;
export const ANONIMIZACIONES_SIMULTANEAS = 2;

/** El cálculo superó el tiempo o la memoria permitidos (documento demasiado complejo). */
export class DocumentoDemasiadoComplejoError extends Error {
  constructor() {
    super("Tiempo o memoria de anonimización agotados");
  }
}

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

const semaforo = new Semaforo(ANONIMIZACIONES_SIMULTANEAS);

function ejecutarWorker(
  entrada: EntradaMotor,
  tiempoMaximoMs: number,
): Promise<SalidaMotor> {
  return new Promise<SalidaMotor>((resolver, rechazar) => {
    const worker = new Worker(join(__dirname, "anonimizar.worker.js"), {
      workerData: entrada,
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
      () => terminar(() => rechazar(new DocumentoDemasiadoComplejoError())),
      tiempoMaximoMs,
    );
    worker.once("message", (mensaje: MensajeWorker) =>
      terminar(() =>
        mensaje.ok
          ? resolver(mensaje.salida)
          : rechazar(new Error("Falló el cálculo de la anonimización")),
      ),
    );
    worker.once("error", (error: NodeJS.ErrnoException) =>
      terminar(() =>
        rechazar(
          error.code === "ERR_WORKER_OUT_OF_MEMORY"
            ? new DocumentoDemasiadoComplejoError()
            : error,
        ),
      ),
    );
    worker.once("exit", () =>
      terminar(() => rechazar(new DocumentoDemasiadoComplejoError())),
    );
  });
}

/**
 * Ejecuta el motor aislado en un hilo con límites de tiempo y memoria.
 * Rechaza con `DocumentoDemasiadoComplejoError` si se agota el tiempo o la memoria.
 */
export async function anonimizarAislado(
  entrada: EntradaMotor,
  tiempoMaximoMs: number = TIEMPO_MAXIMO_ANONIMIZACION_MS,
): Promise<SalidaMotor> {
  await semaforo.adquirir();
  try {
    return await ejecutarWorker(entrada, tiempoMaximoMs);
  } finally {
    semaforo.liberar();
  }
}
