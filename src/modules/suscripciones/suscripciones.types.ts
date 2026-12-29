export const METODOS_PAGO = ["qr", "transferencia", "efectivo", "otro"] as const;
export type MetodoPago = (typeof METODOS_PAGO)[number];

/** Días de prueba de una cuenta nueva. */
export const DIAS_PRUEBA = 14;
/** Desde cuántos días antes del vencimiento se avisa. */
export const DIAS_POR_VENCER = 7;

/** Tras vencer, días con todo abierto salvo la IA. Después la cuenta queda en solo lectura. */
export const DIAS_GRACIA = 7;

/** vigente: todo; gracia: sin IA (también sin plan asignado); lectura: solo consultar, exportar y borrar lo suyo. */
export type FaseSuscripcion = "vigente" | "gracia" | "lectura";
export type EstadoSuscripcion = "sin_plan" | "vencida" | "por_vencer" | "en_prueba" | "al_dia";

export interface Plan {
  id: string;
  nombre: string;
  /** Bolivianos por mes. */
  precioMensual: number;
  tokensMes: number;
  activo: boolean;
}

export interface PlanConUso extends Plan {
  /** Cuentas que lo tienen ahora. */
  cuentas: number;
}

export interface CuentaSuscripcion {
  usuarioId: string;
  nombre: string;
  email: string;
  /** false = el administrador suspendió el acceso. */
  activo: boolean;
  plan: Omit<Plan, "activo"> | null;
  enPrueba: boolean;
  venceEl: string | null;
  /** 0 = vence hoy; negativo = ya venció. */
  diasRestantes: number | null;
  estado: EstadoSuscripcion;
  fase: FaseSuscripcion;
  /** Primer día en solo lectura si no se renueva. */
  soloLecturaDesde: string | null;
  /** Tokens de IA gastados este mes. */
  tokensUsados: number;
}

export interface ResumenSuscripciones {
  resumen: {
    alDia: number;
    enPrueba: number;
    porVencer: number;
    vencidas: number;
    sinPlan: number;
    /** Bolivianos cobrados este mes (sin anulados). */
    ingresosMes: number;
    /** Suma del precio mensual de las cuentas activas, pagadas y vigentes. */
    ingresoMensualPrevisto: number;
  };
  ingresosPorMes: { mes: string; monto: number }[];
  cuentas: CuentaSuscripcion[];
}

export interface PagoVista {
  id: string;
  plan: string;
  meses: number;
  monto: number;
  metodo: MetodoPago;
  referencia: string | null;
  pagadoEl: string;
  cubreDesde: string;
  cubreHasta: string;
  anulado: boolean;
  anuladoMotivo: string | null;
  /** Solo se puede anular el último pago vigente, y si la suscripción no se tocó después. */
  anulable: boolean;
}

/** Motivo por el que una cuenta no puede usar la IA. */
export type BloqueoIa = "suscripcion_vencida" | "cupo_mensual";
