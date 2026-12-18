import { ArticuloRecuperado } from "../ia/redaccion-tipos";
import { NormasService } from "../normas/normas.service";
import { coincide } from "../normas/verificar-cita";
import { consultaDeArticulos, MAX_ARTICULOS, MAX_TEXTO_ARTICULO } from "../redaccion/articulos";
import { Especialidad } from "./especialidades";

/**
 * Artículos del corpus (públicos) de las normas de la especialidad que más se parecen a los textos ANÓNIMOS dados
 * (mensajes del abogado y documentos). La consulta se arma sin seudónimos: nunca entra un dato personal.
 */
export async function articulosDeEspecialidad(
  normas: NormasService,
  especialidad: Especialidad,
  textosAnonimos: string[],
): Promise<ArticuloRecuperado[]> {
  const q = consultaDeArticulos("otro", textosAnonimos);
  if (!q) return [];
  const hallados = (await normas.buscar({ q }))
    .filter((h) => especialidad.normas.some((n) => coincide(h.norma, n)))
    .slice(0, MAX_ARTICULOS);
  const completos = await normas.textosDeArticulos(hallados.map((h) => h.id));
  return completos.map((a) => ({ ...a, texto: a.texto.slice(0, MAX_TEXTO_ARTICULO) }));
}
