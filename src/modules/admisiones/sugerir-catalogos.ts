import { Repository } from "typeorm";
import { AreaDerecho } from "../../entities/area-derecho.entity";
import { TipoCaso } from "../../entities/tipo-caso.entity";

/** Palabras del nombre de un tipo de caso que lo relacionan con cada tipo de proceso del agente. */
const TERMINOS: Record<string, readonly string[]> = {
  divorcio: ["divorcio"],
  asistencia_familiar: ["asistencia"],
  guarda: ["guarda", "tenencia", "custodia"],
  filiacion: ["filiacion", "paternidad"],
  violencia: ["violencia"],
  otro: [],
};

const sinTildes = (t: string): string => t.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

export interface CatalogosSugeridos {
  areaDerechoId: string | null;
  tipoCasoId: string | null;
}

/**
 * Compara el tipo de proceso con los nombres de los catálogos activos. Solo sugiere si la coincidencia es clara
 * (exactamente un tipo de caso; o, sin tipo, exactamente un área «familiar» para un proceso de familia).
 */
export async function sugerirCatalogos(
  tipoProceso: string,
  areas: Repository<AreaDerecho>,
  tipos: Repository<TipoCaso>,
): Promise<CatalogosSugeridos> {
  const terminos = TERMINOS[tipoProceso] ?? [];
  if (terminos.length === 0) return { areaDerechoId: null, tipoCasoId: null };
  const coincidentes = (await tipos.find({ where: { activo: true } })).filter((t) =>
    terminos.some((p) => sinTildes(t.nombre).includes(p)),
  );
  if (coincidentes.length === 1) {
    return { areaDerechoId: coincidentes[0].areaDerechoId, tipoCasoId: coincidentes[0].id };
  }
  const familiares = (await areas.find({ where: { activo: true } })).filter((a) =>
    sinTildes(a.nombre).includes("famil"),
  );
  return { areaDerechoId: familiares.length === 1 ? familiares[0].id : null, tipoCasoId: null };
}
