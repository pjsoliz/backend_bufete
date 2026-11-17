/** PostgreSQL devuelve los COUNT como texto. */
export interface CasoSolicitado {
  tipoCaso: string | null;
  total: string;
}

export interface AbogadoSolicitado {
  abogado: string | null;
  total: string;
}

export interface AreaSolicitada {
  areaDerecho: string | null;
  total: string;
}

export interface ConteoPorEstado {
  estado: string;
  total: string;
}

export interface ConteoPorOrigen {
  origen: string;
  total: string;
}

export interface ConteoPorUrgencia {
  urgencia: string;
  total: string;
}

export interface EstadisticasMes {
  mes: number;
  anio: number;
  totalCitas: number;
  citasPorEstado: ConteoPorEstado[];
  citasPorOrigen: ConteoPorOrigen[];
  citasPorUrgencia: ConteoPorUrgencia[];
}
