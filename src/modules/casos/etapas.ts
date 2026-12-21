/** Etapas del proceso, en orden. El caso solo avanza por esta lista (se pueden saltar etapas, nunca retroceder). */
export const ETAPAS = [
  { clave: "inicio", nombre: "Recepción en despacho" },
  { clave: "demanda_presentada", nombre: "Demanda presentada" },
  { clave: "admision", nombre: "Admisión de la demanda" },
  { clave: "citacion", nombre: "Citación" },
  { clave: "contestacion", nombre: "Contestación" },
  { clave: "audiencia_preliminar", nombre: "Audiencia preliminar" },
  { clave: "audiencia_complementaria", nombre: "Audiencia complementaria / prueba" },
  { clave: "sentencia", nombre: "Sentencia" },
  { clave: "apelacion", nombre: "Apelación" },
  { clave: "ejecucion", nombre: "Ejecución y cumplimiento" },
  { clave: "archivo", nombre: "Archivo" },
] as const;

export const ETAPAS_PROCESALES = ETAPAS.map((e) => e.clave);

/** Posición de la etapa en el proceso; -1 si no existe. */
export function ordenEtapa(clave: string): number {
  return ETAPAS.findIndex((e) => e.clave === clave);
}

/** Como `ordenEtapa`, pero una etapa guardada que no está en la lista cuenta como la primera. */
export function ordenEtapaSeguro(clave: string): number {
  return Math.max(0, ordenEtapa(clave));
}

export function nombreEtapa(clave: string): string {
  return ETAPAS.find((e) => e.clave === clave)?.nombre ?? clave;
}

export const AMBITOS_ACTUACION = ["juzgado", "despacho"] as const;

/** Tipos que un usuario puede registrar a mano; `cambio_etapa`, `cambio_estado`, etc. los pone solo el sistema. */
export const TIPOS_ACTUACION_MANUAL = [
  "nota",
  "audiencia",
  "escrito",
  "notificacion",
  "resolucion",
  "reunion",
  "llamada",
  "otro",
] as const;
