export type NivelRecomendacion = "info" | "atencion" | "alerta";

export interface Recomendacion {
  nivel: NivelRecomendacion;
  titulo: string;
  detalle: string;
  enlace: string | null;
}

export interface MiDesempeno {
  abogado: { id: string; nombreCompleto: string };
  periodo: { desde: string; hasta: string; meses: number };
  resumen: {
    casosActivos: number;
    casosNuevosPeriodo: number;
    /** Se cuenta por `casos.fecha_cierre` (el día en que pasó a cerrado o archivado, hora de Bolivia). */
    casosCerradosPeriodo: number;
    citasPeriodo: number;
    citasAtendidas: number;
    citasCanceladas: number;
    tasaAsistencia: number | null;
    clientesActivos: number;
    clientesNuevosPeriodo: number;
    documentosPendientesRevision: number;
    usoIa: { analisis: number; borradores: number; revisiones: number };
  };
  citasPorMes: { mes: string; total: number; atendidas: number; canceladas: number }[];
  casosPorEstado: { estado: string; total: number }[];
  casosPorArea: { area: string; total: number }[];
  proximasCitas: {
    id: string;
    fecha: string;
    hora: string;
    cliente: string;
    tipoCita: string | null;
    casoCodigo: string | null;
  }[];
  recomendaciones: Recomendacion[];
  /** Lo que viene en los próximos 15 días (plazos, audiencias y citas), ordenado por fecha y hora. */
  proximos: ProximoEvento[];
  /** Casos activos con el vencimiento anterior a hoy (hora de Bolivia). */
  plazosVencidos: number;
  /** Casos activos sin actuación hace más de 30 días (hasta 10, los más antiguos primero). */
  casosSinMovimiento: { casoId: string; codigoCaso: string; titulo: string; diasSinMovimiento: number }[];
  /** Citas pasadas que siguen pendientes o confirmadas (nadie registró cómo terminaron). */
  citasSinResultado: number;
  /** Días promedio que los casos del abogado pasan en cada etapa procesal (`etapa` es la clave de la etapa). */
  diasPromedioPorEtapa: { etapa: string; dias: number }[];
}

export interface ProximoEvento {
  tipo: "plazo" | "audiencia" | "cita";
  fecha: string;
  hora: string | null;
  titulo: string;
  casoId: string | null;
  codigoCaso: string | null;
  citaId: string | null;
}
