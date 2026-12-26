/**
 * Constantes de negocio para el módulo de citas
 */

export const HORARIOS_LABORALES_BASE = [
  "08:00",
  "09:00",
  "10:00",
  "11:00",
  "14:00",
  "15:00",
  "16:00",
] as const;

export const MAX_DIAS_ANTICIPACION = 60;

/** Duración fija de toda cita, en minutos: una cita a las 09:00 ocupa hasta las 10:00 y choca con otra a las 09:30. */
export const DURACION_CITA_MIN = 60;

/** Minutos desde medianoche de una hora `HH:mm` o `HH:mm:ss`. */
export function minutosDeHora(hora: string): number {
  const [h, m] = hora.toString().split(":");
  return Number(h) * 60 + Number(m);
}

/** Dos citas de duración fija chocan si sus horas de inicio distan menos que la duración. */
export function citasSeSuperponen(horaA: string, horaB: string): boolean {
  return Math.abs(minutosDeHora(horaA) - minutosDeHora(horaB)) < DURACION_CITA_MIN;
}

export const ESTADOS_CITA = [
  "pendiente",
  "confirmada",
  "completada",
  "cancelada",
  "no_asistio",
] as const;
export type EstadoCita = (typeof ESTADOS_CITA)[number];


export const ORIGENES_CITA = ["chatbot", "panel_web", "presencial"] as const;
export type OrigenCita = (typeof ORIGENES_CITA)[number];

/** Retorna la fecha y hora actual en Bolivia (UTC-4). */
export function getFechaHoraBolivia(): {
  ahora: Date;
  hoyStr: string; // "YYYY-MM-DD"
  horaStr: string; // "HH:MM"
  limite60DiasStr: string;
} {
  const ahoraUTC = new Date();
  const ahoraBolivia = new Date(ahoraUTC.getTime() - 4 * 60 * 60 * 1000);
  const hoyStr = ahoraBolivia.toISOString().split("T")[0];
  const horaStr = ahoraBolivia.toISOString().split("T")[1].substring(0, 5);
  const limite60Dias = new Date(
    ahoraBolivia.getTime() + MAX_DIAS_ANTICIPACION * 24 * 60 * 60 * 1000,
  );
  const limite60DiasStr = limite60Dias.toISOString().split("T")[0];

  return { ahora: ahoraBolivia, hoyStr, horaStr, limite60DiasStr };
}
