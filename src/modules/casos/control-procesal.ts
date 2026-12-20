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
    diasEnEtapaActual: number;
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

/**
 * Arma la línea de tiempo del caso. Cada `cambio_etapa` marca el inicio de la etapa a la que entra; la primera
 * etapa empieza en `fecha_inicio`. Una etapa anterior a la actual sin ningún ingreso es `omitida`.
 * Casos antiguos sin ningún `cambio_etapa`: las anteriores a la actual quedan `completada` sin fechas.
 */
export function construirControlProcesal(
  caso: Pick<Caso, "id" | "estado" | "etapaProcesal" | "fechaInicio">,
  actuaciones: ActuacionControl[],
  hoy: string,
): ControlProcesal {
  const actual = Math.max(0, ordenEtapa(caso.etapaProcesal));
  const cambios = actuaciones.filter((a) => a.tipo === "cambio_etapa" && a.etapa);
  const antiguo = cambios.length === 0;

  const inicios = new Map<number, string>();
  inicios.set(0, caso.fechaInicio);
  if (antiguo) inicios.set(actual, caso.fechaInicio);
  for (const c of cambios) {
    const orden = ordenEtapa(c.etapa as string);
    if (orden > 0) inicios.set(orden, c.fecha);
  }
  const visitadas = [...inicios.keys()].filter((o) => o <= actual).sort((a, b) => a - b);

  const etapas: EtapaControl[] = ETAPAS.map((e, orden) => {
    const base = { clave: e.clave, nombre: e.nombre, orden: orden + 1 };
    if (orden > actual) {
      return { ...base, estado: "pendiente", fechaInicio: null, fechaFin: null, dias: null };
    }
    if (antiguo && orden < actual) {
      return { ...base, estado: "completada", fechaInicio: null, fechaFin: null, dias: null };
    }
    if (!visitadas.includes(orden)) {
      return { ...base, estado: "omitida", fechaInicio: null, fechaFin: null, dias: null };
    }
    const fechaInicio = inicios.get(orden) ?? null;
    if (orden === actual) {
      return {
        ...base,
        estado: "actual",
        fechaInicio,
        fechaFin: null,
        dias: fechaInicio ? diasEntre(fechaInicio, hoy) : null,
      };
    }
    const siguienteVisitada = visitadas.find((o) => o > orden);
    const fechaFin = siguienteVisitada === undefined ? null : (inicios.get(siguienteVisitada) ?? null);
    return {
      ...base,
      estado: "completada",
      fechaInicio,
      fechaFin,
      dias: fechaInicio && fechaFin ? diasEntre(fechaInicio, fechaFin) : null,
    };
  });

  const siguiente = ETAPAS[actual + 1];
  const juzgado = actuaciones.filter((a) => a.ambito === "juzgado").length;
  const fechas = actuaciones.map((a) => a.fecha).sort();
  const inicioActual = etapas[actual].fechaInicio ?? caso.fechaInicio;

  return {
    casoId: caso.id,
    estado: caso.estado,
    etapaActual: ETAPAS[actual].clave,
    siguiente: siguiente ? { clave: siguiente.clave, nombre: siguiente.nombre } : null,
    etapas,
    actuaciones,
    resumen: {
      diasTotales: diasEntre(caso.fechaInicio, hoy),
      diasEnEtapaActual: diasEntre(inicioActual, hoy),
      actuacionesJuzgado: juzgado,
      actuacionesDespacho: actuaciones.length - juzgado,
      ultimaActuacion: fechas.length ? fechas[fechas.length - 1] : null,
    },
  };
}
