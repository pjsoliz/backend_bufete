import { CitaVerificada } from "../../entities/ia-borrador.entity";
import { CitaDeclarada } from "../ia/redaccion-tipos";
import { extraerCitasDeTexto } from "../normas/citas-en-texto";
import { ResultadoCita } from "../normas/verificar-cita";

/** Máximo de citas distintas que se comprueban por borrador. */
export const MAX_CITAS_VERIFICADAS = 60;

/** Forma normalizada de una cita declarada (espacios de la norma colapsados, artículo recortado): una sola regla para verificar y para buscar. */
export function textoDeCita(norma: string, articulo: string): string {
  return `Art. ${String(articulo).trim()} de la ${String(norma).replace(/\s+/g, " ").trim()}`;
}

export interface VerificadorDeCita {
  verificarCita(texto: string): Promise<ResultadoCita>;
}

/**
 * Verificador de citas: junta las citas declaradas por el Redactor (`citas`) y las del texto («Art. N de la Ley N»),
 * sin repetir, y comprueba cada una contra el corpus. Estados: `verificada`, `no_verificada` (la norma o el artículo
 * no están en el corpus, o el formato no se reconoce) y `derogada` (el artículo existe pero no está vigente).
 */
export async function verificarCitas(
  corpus: VerificadorDeCita,
  declaradas: CitaDeclarada[],
  texto: string,
): Promise<CitaVerificada[]> {
  const unicas = new Map<string, CitaDeclarada>();
  const agregar = (c: CitaDeclarada): void => {
    const articulo = String(c.articulo).trim();
    const norma = String(c.norma).replace(/\s+/g, " ").trim();
    if (!articulo || !norma) return;
    const llave = `${articulo.toLowerCase()}|${norma.toLowerCase()}`;
    if (!unicas.has(llave) && unicas.size < MAX_CITAS_VERIFICADAS) unicas.set(llave, { norma, articulo });
  };
  declaradas.forEach(agregar);
  extraerCitasDeTexto(texto).forEach(agregar);

  const resultado: CitaVerificada[] = [];
  for (const c of unicas.values()) {
    const cita = textoDeCita(c.norma, c.articulo);
    const r = await corpus.verificarCita(cita);
    if (r.estado === "VERIFICADO") {
      resultado.push({
        cita,
        norma: r.norma,
        articulo: r.articulo,
        estado: r.vigente ? "verificada" : "derogada",
        motivo: null,
        fuente: r.fuente,
      });
    } else {
      resultado.push({
        cita,
        norma: c.norma,
        articulo: c.articulo,
        estado: "no_verificada",
        motivo: r.motivo,
        fuente: null,
      });
    }
  }
  return resultado;
}
