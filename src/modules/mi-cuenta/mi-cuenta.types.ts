import { CuentaSuscripcion, PagoVista } from "../suscripciones/suscripciones.types";

/** Lo que el abogado ve de su propia suscripción. */
export interface MiSuscripcion
  extends Pick<CuentaSuscripcion, "plan" | "enPrueba" | "venceEl" | "diasRestantes" | "estado" | "fase" | "soloLecturaDesde" | "tokensUsados"> {
  /** Cómo pagar o renovar, tal como lo escribió el dueño de la plataforma; null si no lo configuró. */
  contacto: string | null;
  /** Última copia de sus datos que descargó (ISO), o null. */
  ultimaExportacion: string | null;
}

export type MiPago = Omit<PagoVista, "anulable" | "anuladoMotivo">;

export interface RecuentoDatos {
  clientes: number;
  casos: number;
  citas: number;
  documentos: number;
  conversaciones: number;
}
