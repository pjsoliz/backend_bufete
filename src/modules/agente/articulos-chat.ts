import { ArticuloRecuperado } from "../ia/redaccion-tipos";
import { NormasService } from "../normas/normas.service";
import { coincide } from "../normas/verificar-cita";
import { consultaDeArticulos, MAX_TEXTO_ARTICULO } from "../redaccion/articulos";
import { Especialidad } from "./especialidades";

/** Máximo de artículos que recibe el especialista del chat. */
const MAX_ARTICULOS_CHAT = 12;
/** De ellos, los que se reservan a la pregunta actual para que el historial no la tape. */
const MAX_ARTICULOS_PREGUNTA = 8;

/**
 * Artículos del corpus (públicos) de las normas de la especialidad: primero los que responden a la pregunta actual y
 * después los del resto de la conversación y los documentos. Solo recibe textos ANÓNIMOS y la consulta se arma sin
 * seudónimos: nunca entra un dato personal.
 */
export async function articulosDeEspecialidad(
  normas: NormasService,
  especialidad: Especialidad,
  preguntaAnonima: string,
  contextoAnonimo: string[],
): Promise<ArticuloRecuperado[]> {
  const buscar = async (textos: string[]): Promise<string[]> => {
    const q = consultaDeArticulos("otro", textos);
    if (!q) return [];
    const hallados = await normas.buscar({ q });
    return hallados.filter((h) => especialidad.normas.some((n) => coincide(h.norma, n))).map((h) => h.id);
  };
  const [dePregunta, deContexto] = await Promise.all([
    buscar([preguntaAnonima]),
    buscar([preguntaAnonima, ...contextoAnonimo]),
  ]);
  const ids = [...new Set([...dePregunta.slice(0, MAX_ARTICULOS_PREGUNTA), ...deContexto, ...dePregunta])];
  const completos = await normas.textosDeArticulos(ids.slice(0, MAX_ARTICULOS_CHAT));
  return completos.map((a) => ({ ...a, texto: a.texto.slice(0, MAX_TEXTO_ARTICULO) }));
}
