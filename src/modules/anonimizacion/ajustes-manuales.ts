import { BadRequestException } from "@nestjs/common";
import { Anonimizacion } from "../../entities/anonimizacion.entity";
import { normalizarValor } from "./motor/motor";
import { solapan } from "./motor/normalizar";
import { AjusteQuitar, Ajustes, MapaSeudonimos } from "./motor/tipos";

/** Tope de ajustes acumulados por documento. */
const MAX_AJUSTES_ACUMULADOS = 2000;
/** Largo máximo de un dato agregado a mano. */
const MAX_LARGO_DATO = 500;
/** PERSONA y MENOR agregados a mano: máximo de palabras y de caracteres. */
const MAX_PALABRAS_NOMBRE = 6;
const MAX_LARGO_NOMBRE = 80;
/** Tope de valores «no es dato» guardados en el mapa de un caso. */
export const MAX_NO_ES_DATO = 5000;

/** Reglas de un dato agregado a mano (400 con mensaje claro si no se cumplen). */
export function validarAgregado(
  texto: string,
  a: { inicio: number; fin: number; categoria: string },
): void {
  const parte = texto.slice(a.inicio, a.fin);
  const alfanumericos = parte.match(/[\p{L}\p{N}]/gu)?.length ?? 0;
  if (alfanumericos < 2) {
    throw new BadRequestException(
      "Un dato agregado debe tener al menos 2 caracteres alfanuméricos",
    );
  }
  if (a.fin - a.inicio > MAX_LARGO_DATO) {
    throw new BadRequestException(
      `Un dato agregado admite como máximo ${MAX_LARGO_DATO} caracteres`,
    );
  }
  if (a.categoria === "PERSONA" || a.categoria === "MENOR") {
    const palabras = parte.trim().split(/\s+/).filter(Boolean).length;
    if (palabras > MAX_PALABRAS_NOMBRE || a.fin - a.inicio > MAX_LARGO_NOMBRE) {
      throw new BadRequestException(
        `Un nombre agregado (PERSONA o MENOR) admite como máximo ${MAX_PALABRAS_NOMBRE} palabras y ${MAX_LARGO_NOMBRE} caracteres`,
      );
    }
  }
}

/**
 * Aplica los ajustes de la petición sobre los guardados (función pura salvo los errores 400).
 * `quitar` solo acepta el rango exacto de una entidad actual o de un agregado.
 */
export function planificarAjustes(
  texto: string,
  previa: Anonimizacion,
  mapa: MapaSeudonimos,
  agregar: { inicio: number; fin: number; categoria: string }[],
  quitar: { inicio: number; fin: number }[],
): {
  ajustes: Ajustes;
  mapa: MapaSeudonimos;
  noEsDato: Set<string>;
  deshechos: AjusteQuitar[];
} {
  const noEsDato = new Set(mapa.noEsDato);
  const previos = previa.ajustes as Ajustes;
  const agregadosIniciales = previos.agregar;
  let agregados = [...previos.agregar];
  let quitados = [...previos.quitar];
  const deshechos: AjusteQuitar[] = [];
  const claveDe = (categoria: string, inicio: number, fin: number): string =>
    `${categoria}|${normalizarValor(texto.slice(inicio, fin))}`;
  const mismo = (x: { inicio: number; fin: number }, y: { inicio: number; fin: number }) =>
    x.inicio === y.inicio && x.fin === y.fin;

  const unicos = quitar.filter((q, i) => quitar.findIndex((x) => mismo(x, q)) === i);
  for (const q of unicos) {
    if (agregadosIniciales.some((a) => mismo(a, q))) {
      // Un agregado se deshace sin más: no se marca como «no es dato» del caso.
      agregados = agregados.filter((a) => !mismo(a, q));
      deshechos.push({ inicio: q.inicio, fin: q.fin });
      continue;
    }
    const entidad = previa.entidades.find((e) => mismo(e, q));
    if (!entidad) {
      throw new BadRequestException(
        "Solo se puede quitar un dato detectado o agregado: el rango debe coincidir exactamente con él",
      );
    }
    noEsDato.add(claveDe(entidad.categoria, entidad.inicio, entidad.fin));
    agregados = agregados.filter((a) => !solapan(a, entidad));
    if (!quitados.some((x) => mismo(x, q))) quitados.push({ inicio: q.inicio, fin: q.fin });
  }
  for (const a of agregar) {
    quitados = quitados.filter((q) => !solapan(q, a));
    // Restablecer: solo se retira la entrada de esa categoría y ese valor.
    noEsDato.delete(claveDe(a.categoria, a.inicio, a.fin));
    agregados = agregados.filter((x) => !mismo(x, a));
    agregados.push({
      inicio: a.inicio,
      fin: a.fin,
      categoria: a.categoria as Ajustes["agregar"][number]["categoria"],
    });
  }
  if (agregados.length > MAX_AJUSTES_ACUMULADOS || quitados.length > MAX_AJUSTES_ACUMULADOS) {
    throw new BadRequestException("Demasiados ajustes acumulados en este documento");
  }
  if (noEsDato.size > MAX_NO_ES_DATO) {
    throw new BadRequestException("Demasiados valores marcados como «no es dato» en este caso");
  }
  return { ajustes: { agregar: agregados, quitar: quitados }, mapa, noEsDato, deshechos };
}
