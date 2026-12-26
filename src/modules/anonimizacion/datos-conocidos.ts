import { RiesgoResidual } from "./dto/ajustes.dto";
import { numeroBaseCI } from "./motor/detectores";
import { EXCLUIDOS } from "./motor/diccionarios";
import { normalizarValor } from "./motor/motor";

const escaparPatron = (v: string): string => v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Posiciones de los datos reales conocidos (nombres, teléfonos...) dentro de un texto sin caso. Los números se buscan
 * con separadores opcionales; el resto ignora mayúsculas y espacios repetidos.
 */
export function hallazgosDeConocidos(texto: string, conocidos: string[]): RiesgoResidual[] {
  const salida: RiesgoResidual[] = [];
  for (const valor of conocidos) {
    const esCI = /^\d[\d .]*(?:\s?-\s?(?:\d[a-z]|[a-z]\d?))?(?:\s?[a-z]{2})?\s*$/i.test(valor);
    const digitos = esCI ? numeroBaseCI(valor) : valor.replace(/\D/g, "");
    const numerico = esCI
      ? digitos.length >= 5
      : digitos.length >= 5 && digitos.length >= valor.replace(/\s/g, "").length * 0.7;
    const patron = numerico
      ? [...digitos].join("[ .-]?") +
        "(?:\\s?-\\s?(?:\\d[a-z]|[a-z]\\d?))?(?:\\s?(?:lp|cb|sc|or|pt|ch|tj|be|pd))?"
      : valor.split(/\s+/).map(escaparPatron).join("\\s+");
    let regex: RegExp;
    try {
      regex = new RegExp(`(?<![\\p{L}\\p{N}])${patron}(?![\\p{L}\\p{N}])`, "giu");
    } catch {
      continue;
    }
    for (const m of texto.matchAll(regex)) {
      salida.push({ categoria: numerico ? "DIGITOS" : "NOMBRE_PROBABLE", inicio: m.index, fin: m.index + m[0].length });
    }
  }
  return salida;
}

const RELACION =
  /(?<![\p{L}])(?:mi|mis|su|sus)\s+(?:cliente|clienta|hijo|hija|menor|esposo|esposa|hermano|hermana)\s+(\p{L}[\p{L}'’-]+)/giu;

/** Una palabra con mayúscula inicial tras «mi cliente», «mi hijo»... es casi siempre un nombre propio. */
export function hallazgosPorRelacion(texto: string): RiesgoResidual[] {
  const salida: RiesgoResidual[] = [];
  for (const m of texto.matchAll(RELACION)) {
    const nombre = m[1];
    // Solo cuenta si empieza con mayúscula (un nombre propio), no «mi hijo menor».
    if (nombre[0] === nombre[0].toLowerCase()) continue;
    if (EXCLUIDOS.has(normalizarValor(nombre))) continue;
    const fin = m.index + m[0].length;
    salida.push({ categoria: "NOMBRE_PROBABLE", inicio: fin - nombre.length, fin });
  }
  return salida;
}
