import { citasSeSuperponen, HORARIOS_LABORALES_BASE, MAX_DIAS_ANTICIPACION } from "../citas/citas.constants";

/**
 * Fecha y hora sugeridas para la cita de una admisión (Fase 9). Mismas reglas que `citas`: no pasada, a lo sumo 60 días
 * adelante, de lunes a viernes y sin chocar con otra cita del abogado. Funciones puras sobre cadenas `YYYY-MM-DD`.
 */

const MESES: Record<string, number> = {
  enero: 1,
  febrero: 2,
  marzo: 3,
  abril: 4,
  mayo: 5,
  junio: 6,
  julio: 7,
  agosto: 8,
  septiembre: 9,
  setiembre: 9,
  octubre: 10,
  noviembre: 11,
  diciembre: 12,
};

const HORA_PREFERIDA = "09:00";

function aFecha(y: number, m: number, d: number): string | null {
  if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const f = new Date(Date.UTC(y, m - 1, d));
  if (f.getUTCFullYear() !== y || f.getUTCMonth() !== m - 1 || f.getUTCDate() !== d) return null;
  return f.toISOString().slice(0, 10);
}

/**
 * `YYYY-MM-DD` a partir de un texto de fecha («2027-01-20», «20/01/2027», «20-01-2027», «20 de enero de 2027»);
 * null si no se reconoce. Acotada: sin cuantificadores anidados.
 */
export function parsearFechaMencionada(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const t = texto
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .slice(0, 200);
  let m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t);
  if (m) return aFecha(Number(m[1]), Number(m[2]), Number(m[3]));
  m = /\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})\b/.exec(t);
  if (m) return aFecha(Number(m[3]), Number(m[2]), Number(m[1]));
  m = /\b(\d{1,2})(?:\s{1,3}de)?\s{1,3}([a-z]{4,10})(?:\s{1,3}(?:de|del))?\s{1,3}(\d{4})\b/.exec(t);
  if (m && MESES[m[2]] !== undefined) return aFecha(Number(m[3]), MESES[m[2]], Number(m[1]));
  return null;
}

export function sumarDias(fecha: string, dias: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + dias)).toISOString().slice(0, 10);
}

export function esDiaHabil(fecha: string): boolean {
  const [y, m, d] = fecha.split("-").map(Number);
  const dia = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return dia !== 0 && dia !== 6;
}

/** `hora` está libre si ninguna cita ocupada del día se superpone con ella (cada cita dura 60 minutos). */
export function horaLibre(ocupadas: ReadonlySet<string>, fecha: string, hora: string): boolean {
  const prefijo = `${fecha}|`;
  for (const ocupada of ocupadas) {
    if (ocupada.startsWith(prefijo) && citasSeSuperponen(ocupada.slice(prefijo.length), hora)) return false;
  }
  return true;
}

/** Primera hora laboral libre del día, prefiriendo las 09:00; null si todas están ocupadas. */
export function primeraHoraLibre(ocupadas: ReadonlySet<string>, fecha: string): string | null {
  const orden = [HORA_PREFERIDA, ...HORARIOS_LABORALES_BASE.filter((h) => h !== HORA_PREFERIDA)];
  return orden.find((h) => horaLibre(ocupadas, fecha, h)) ?? null;
}

/**
 * Fecha y hora a sugerir. Si el texto menciona una fecha futura, hábil, dentro de 60 días y con una hora libre, esa;
 * si no, el próximo día hábil a las 09:00 (el primero con esa hora libre; si no hay ninguno en dos semanas, el primer
 * día hábil).
 */
export function sugerirFechaCita(
  hoy: string,
  mencionada: string | null,
  ocupadas: ReadonlySet<string>,
): { fecha: string; hora: string } {
  const limite = sumarDias(hoy, MAX_DIAS_ANTICIPACION);
  if (mencionada && mencionada > hoy && mencionada <= limite && esDiaHabil(mencionada)) {
    const hora = primeraHoraLibre(ocupadas, mencionada);
    if (hora) return { fecha: mencionada, hora };
  }
  let primero: string | null = null;
  let fecha = hoy;
  for (let i = 0; i < 21; i++) {
    fecha = sumarDias(fecha, 1);
    if (!esDiaHabil(fecha)) continue;
    primero ??= fecha;
    if (horaLibre(ocupadas, fecha, HORA_PREFERIDA)) return { fecha, hora: HORA_PREFERIDA };
  }
  return { fecha: primero ?? sumarDias(hoy, 1), hora: HORA_PREFERIDA };
}
