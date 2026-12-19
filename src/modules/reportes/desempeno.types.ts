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
    /** Fecha de cierre = la última actuación de cambio a cerrado/archivado; si no hay, `updated_at` del caso (aproximada). */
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
  casosPorTipo: { tipo: string; total: number }[];
  proximasCitas: {
    id: string;
    fecha: string;
    hora: string;
    cliente: string;
    tipoCita: string | null;
    casoCodigo: string | null;
  }[];
  recomendaciones: Recomendacion[];
}
