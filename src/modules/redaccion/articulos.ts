import { PATRON_SEUDONIMO } from "../anonimizacion/motor/tipos";
import { TipoEscrito } from "../../entities/ia-flujo.entity";
import { ArticuloRecuperado } from "../ia/redaccion-tipos";
import { NormasService } from "../normas/normas.service";

/** Máximo de artículos que se pasan al Redactor. */
export const MAX_ARTICULOS = 8;
/** Máximo de caracteres del texto de cada artículo en el prompt. */
export const MAX_TEXTO_ARTICULO = 1500;
const MAX_PALABRAS = 12;
const MAX_CONSULTA = 200;

const POR_TIPO: Record<TipoEscrito, string[]> = {
  demanda: ["demanda"],
  contestacion: ["contestación"],
  memorial: ["memorial"],
  recurso: ["recurso"],
  otro: [],
  dictamen: ["dictamen"],
  informe_cliente: [],
  conciliacion: ["conciliación"],
  estrategia_probatoria: ["prueba"],
};

const VACIAS = new Set(
  (
    "sobre entre desde hasta cuando donde porque aunque mientras tambien cada todos todas ambos otros otras estos estas " +
    "esta este esto ellos ellas nosotros nuestro nuestra nuestros nuestras suyo suya suyos suyas dicho dicha dichos dichas " +
    "mismo misma tiene tienen tenia habia fueron siendo hacer hecho hechos solicito solicita presente presenta demanda " +
    "documento documentos juzgado ciudad señor señora ante para pero como cual cuales segun través"
  ).split(" "),
);

/**
 * Consulta de búsqueda en el corpus (`websearch_to_tsquery`, palabras unidas con `or`): palabras del tipo de escrito
 * y las más frecuentes de los hechos ANONIMIZADOS. Los seudónimos se quitan antes, así que nunca entra un dato
 * personal en la consulta. Devuelve null si no hay palabras.
 */
export function consultaDeArticulos(tipo: TipoEscrito, textosAnonimos: string[]): string | null {
  const sinSeudonimos = textosAnonimos.join("\n").replace(new RegExp(PATRON_SEUDONIMO.source, "g"), " ");
  const frecuencia = new Map<string, number>();
  for (const m of sinSeudonimos.toLowerCase().matchAll(/\p{L}{5,25}/gu)) {
    const p = m[0];
    if (VACIAS.has(p)) continue;
    frecuencia.set(p, (frecuencia.get(p) ?? 0) + 1);
  }
  const ordenadas = [...frecuencia.entries()]
    .map(([palabra, n], i) => ({ palabra, n, i }))
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .map((x) => x.palabra);
  const palabras: string[] = [...POR_TIPO[tipo]];
  for (const p of ordenadas) {
    if (palabras.length >= MAX_PALABRAS) break;
    if (!palabras.includes(p)) palabras.push(p);
  }
  let consulta = "";
  for (const p of palabras) {
    const siguiente = consulta ? `${consulta} or ${p}` : p;
    if (siguiente.length > MAX_CONSULTA) break;
    consulta = siguiente;
  }
  return consulta.length >= 2 ? consulta : null;
}

/** Artículos del corpus (públicos) pertinentes para un tipo de escrito y unos textos anonimizados. */
export async function recuperarArticulos(
  normas: NormasService,
  tipo: TipoEscrito,
  textosAnonimos: string[],
): Promise<ArticuloRecuperado[]> {
  const q = consultaDeArticulos(tipo, textosAnonimos);
  if (!q) return [];
  const hallados = (await normas.buscar({ q })).slice(0, MAX_ARTICULOS);
  const completos = await normas.textosDeArticulos(hallados.map((h) => h.id));
  return completos.map((a) => ({ ...a, texto: a.texto.slice(0, MAX_TEXTO_ARTICULO) }));
}
