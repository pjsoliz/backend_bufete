import { parentPort, workerData } from "node:worker_threads";
import { anonimizar } from "./motor";
import { EntradaMotor, SalidaMotor } from "./tipos";

/** Se ejecuta dentro de un `worker_threads.Worker` con límite de memoria y de tiempo (ver `ejecutar-aislado.ts`). */
export type MensajeWorker =
  | { ok: true; salida: SalidaMotor }
  | { ok: false };

try {
  const salida = anonimizar(workerData as EntradaMotor);
  parentPort?.postMessage({ ok: true, salida } satisfies MensajeWorker);
} catch {
  parentPort?.postMessage({ ok: false } satisfies MensajeWorker);
}
