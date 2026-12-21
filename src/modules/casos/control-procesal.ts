import { Caso } from "../../entities/caso.entity";
import { ETAPAS, ordenEtapa } from "./etapas";

export type EstadoEtapa = "completada" | "actual" | "pendiente" | "omitida";

export interface EtapaControl {
  clave: string;
  nombre: string;
  orden: number;
  estado: EstadoEtapa;
  fechaInicio: string | null;
  fechaFin: string | null;
  dias: number | null;
}

export interface ActuacionControl {
  id: string;
  tipo: string;
  titulo: string;
  descripcion: string | null;
  ambito: "juzgado" | "despacho";
  fecha: string;
  etapa: string | null;
  usuario: string | null;
  createdAt: Date;
}

export interface ControlProcesal {
  casoId: string;
  estado: string;
  etapaActual: string;
  siguiente: { clave: string; nombre: string } | null;
  etapas: EtapaControl[];
  actuaciones: ActuacionControl[];
  resumen: {
    diasTotales: number;
    diasEnEtapaActual: number | null;
    actuacionesJuzgado: number;
    actuacionesDespacho: number;
    ultimaActuacion: string | null;
  };
}

const MS_DIA = 24 * 60 * 60 * 1000;

function diasEntre(desde: string, hasta: string): number {
  const d = (Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / MS_DIA;
  return Math.max(0, Math.round(d));
}

/** Fila de actuación tal como sale de la base; `etapaAnterior` solo se usa para el cálculo y no se devuelve. */
export type ActuacionFila = ActuacionControl & { etapaAnterior?: string | null };

/**
 * Arma la línea de tiempo del caso. Cada `cambio_etapa` cierra la etapa de origen (`etapaAnterior`) y abre la de
 * destino en la fecha del acto; las etapas entre ambas son `omitida`. La primera etapa empieza en `fecha_inicio`.
 * Lo que el caso ya había superado antes de su primer cambio registrado (casos antiguos) es `completada` sin fechas.
 * Si no se conoce cuándo empezó la etapa actual (caso antiguo sin cambios), `fechaInicio` y `dias` son null.
 */
export function construirControlProcesal(
  caso: Pick<Caso, "id" | "estado" | "etapaProcesal" | "fechaInicio">,
  filas: ActuacionFila[],
  hoy: string,
): ControlProcesal {
  const actual = Math.max(0, ordenEtapa(caso.etapaProcesal));
  const actuaciones: ActuacionControl[] = filas.map(({ etapaAnterior: _omitida, ...resto }) => resto);
  const cambios = filas.filter((a) => a.tipo === "cambio_etapa" && a.etapa && ordenEtapa(a.etapa) > 0);

  const estados: EstadoEtapa[] = ETAPAS.map((_e, o) =>
    o > actual ? "pendiente" : o === actual ? "actual" : "completada",
  );
  const inicios = new Map<number, string | null>();
  const fines = new Map<number, string | null>();

  let previo = 0; // etapa en la que estaba el caso antes del cambio que se procesa
  if (cambios.length === 0) {
    // Sin historial: lo anterior a la actual se da por completado, sin fechas.
    if (actual === 0) inicios.set(0, caso.fechaInicio);
  } else {
    const origen0 = cambios[0].etapaAnterior ? ordenEtapa(cambios[0].etapaAnterior) : 0;
    previo = Math.max(0, origen0);
    // Si el caso ya venía avanzado antes del primer cambio, no se sabe cuándo empezó esa etapa.
    inicios.set(previo, previo === 0 ? caso.fechaInicio : null);
    for (const c of cambios) {
      const destino = ordenEtapa(c.etapa as string);
      const origen = c.etapaAnterior && ordenEtapa(c.etapaAnterior) >= 0 ? ordenEtapa(c.etapaAnterior) : previo;
      fines.set(origen, c.fecha);
      for (let k = origen + 1; k < destino && k < actual; k++) estados[k] = "omitida";
      inicios.set(destino, c.fecha);
      previo = destino;
    }
    // Etapa actual cambiada sin registro (no debería ocurrir): no se conoce su inicio.
    if (previo !== actual) inicios.set(actual, null);
  }

  const etapas: EtapaControl[] = ETAPAS.map((e, o) => {
    const estado = estados[o];
    const base = { clave: e.clave, nombre: e.nombre, orden: o + 1, estado };
    if (estado === "pendiente" || estado === "omitida") {
      return { ...base, fechaInicio: null, fechaFin: null, dias: null };
    }
    const fechaInicio = inicios.get(o) ?? null;
    const fechaFin = estado === "actual" ? null : (fines.get(o) ?? null);
    const hasta = estado === "actual" ? hoy : fechaFin;
    return {
      ...base,
      fechaInicio,
      fechaFin,
      dias: fechaInicio && hasta ? diasEntre(fechaInicio, hasta) : null,
    };
  });

  const siguiente = ETAPAS[actual + 1];
  const juzgado = actuaciones.filter((x) => x.ambito === "juzgado").length;
  const fechas = actuaciones.map((x) => x.fecha).sort();

  return {
    casoId: caso.id,
    estado: caso.estado,
    etapaActual: ETAPAS[actual].clave,
    siguiente: siguiente ? { clave: siguiente.clave, nombre: siguiente.nombre } : null,
    etapas,
    actuaciones,
    resumen: {
      diasTotales: diasEntre(caso.fechaInicio, hoy),
      diasEnEtapaActual: etapas[actual].dias,
      actuacionesJuzgado: juzgado,
      actuacionesDespacho: actuaciones.length - juzgado,
      ultimaActuacion: fechas.length ? fechas[fechas.length - 1] : null,
    },
  };
}
