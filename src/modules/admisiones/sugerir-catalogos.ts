import { Repository } from "typeorm";
import { AreaDerecho } from "../../entities/area-derecho.entity";

/** Tipos de proceso del agente que pertenecen al área de familia (`otro` no sugiere ninguna). */
const PROCESOS_DE_FAMILIA: readonly string[] = ["divorcio", "asistencia_familiar", "guarda", "filiacion", "violencia"];

const sinTildes = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export interface CatalogosSugeridos {
  areaDerechoId: string | null;
}

/**
 * Sugiere el área de derecho para el tipo de proceso: solo si es un proceso de familia y hay exactamente un área
 * activa «familiar» en el catálogo.
 */
export async function sugerirCatalogos(
  tipoProceso: string,
  areas: Repository<AreaDerecho>,
): Promise<CatalogosSugeridos> {
  if (!PROCESOS_DE_FAMILIA.includes(tipoProceso)) return { areaDerechoId: null };
  const familiares = (await areas.find({ where: { activo: true } })).filter((a) =>
    sinTildes(a.nombre).includes("famil"),
  );
  return { areaDerechoId: familiares.length === 1 ? familiares[0].id : null };
}
