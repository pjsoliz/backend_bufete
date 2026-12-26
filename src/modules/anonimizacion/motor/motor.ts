import {
  detectarCausas,
  detectarCI,
  detectarCIsConocidos,
  detectarCorreos,
  detectarAliasesDePersonas,
  detectarCuentas,
  detectarDelMapa,
  detectarDirecciones,
  detectarFechasNacimiento,
  detectarMatriculas,
  detectarMenores,
  detectarNIT,
  detectarNombresConocidos,
  detectarPersonasCapitalizadas,
  detectarPersonasEnMayusculas,
  detectarPersonasPorDisparador,
  detectarPersonasPorEtiqueta,
  detectarPlacas,
  detectarTelefonos,
  marcarToponimos,
} from "./detectores";
import {
  detectarFechas,
  detectarInstituciones,
  detectarJuzgados,
  detectarLugares,
  detectarMontos,
} from "./detectores-ampliados";
import { normalizarIndexado, normalizarValor, solapan } from "./normalizar";
import {
  Candidato,
  Categoria,
  Contexto,
  Entidad,
  EntradaMotor,
  esClaveDeEdad,
  MapaSeudonimos,
  SalidaMotor,
} from "./tipos";

export { normalizarValor } from "./normalizar";
export { escanearRiesgoResidual } from "./escaner";

export function clonarMapa(mapa: MapaSeudonimos): MapaSeudonimos {
  return {
    version: 1,
    contadores: { ...mapa.contadores },
    entradas: { ...mapa.entradas },
    noEsDato: [...mapa.noEsDato],
  };
}

/**
 * Elige entre candidatos solapados: primero los agregados a mano, luego el más largo,
 * luego el de mayor prioridad y, al final, el que aparece antes.
 */
function resolverSolapamientos(
  candidatos: Candidato[],
  largoTexto: number,
): Candidato[] {
  const ordenados = candidatos
    .filter((c) => c.inicio >= 0 && c.fin <= largoTexto && c.fin > c.inicio)
    .sort(
      (a, b) =>
        Number(!!b.forzada) - Number(!!a.forzada) ||
        b.fin - b.inicio - (a.fin - a.inicio) ||
        a.prioridad - b.prioridad ||
        a.inicio - b.inicio,
    );
  const ocupado = new Uint8Array(largoTexto);
  const ganadores: Candidato[] = [];
  const perdedores: Candidato[] = [];
  for (const c of ordenados) {
    let libre = true;
    for (let i = c.inicio; i < c.fin; i++) {
      if (ocupado[i] === 1) {
        libre = false;
        break;
      }
    }
    if (!libre) {
      perdedores.push(c);
      continue;
    }
    ocupado.fill(1, c.inicio, c.fin);
    ganadores.push({ ...c });
  }
  return unirSolapesParciales(ganadores, perdedores);
}

/**
 * Un candidato que perdió pero solapa solo en parte a un ganador dejaría un trozo del dato
 * en claro: el ganador se amplía al rango unión (anonimizar de más es preferible a filtrar).
 */
function unirSolapesParciales(ganadores: Candidato[], perdedores: Candidato[]): Candidato[] {
  for (const p of perdedores) {
    const g = ganadores.find((x) => x.inicio < p.fin && p.inicio < x.fin);
    if (!g) continue;
    g.inicio = Math.min(g.inicio, p.inicio);
    g.fin = Math.max(g.fin, p.fin);
  }
  const ordenados = ganadores.sort((a, b) => a.inicio - b.inicio);
  const resultado: Candidato[] = [];
  for (const g of ordenados) {
    const ultimo = resultado[resultado.length - 1];
    if (ultimo && g.inicio < ultimo.fin) {
      ultimo.fin = Math.max(ultimo.fin, g.fin);
      continue;
    }
    resultado.push(g);
  }
  return resultado;
}

/** Solo FECHA: conserva el año para no perder la cronología (` (2021)`); vacío si el dato no trae un año de 4 cifras. */
function sufijoAnio(categoria: Categoria, clave: string): string {
  if (categoria !== "FECHA") return "";
  const anios = clave.match(/(?<!\d)\d{4}(?!\d)/g);
  return anios ? ` (${anios[anios.length - 1]})` : "";
}

function seudonimoPara(
  mapa: MapaSeudonimos,
  categoria: Categoria,
  clave: string,
): string {
  const existente = mapa.entradas[clave];
  if (existente) return existente;
  const n = (mapa.contadores[categoria] ?? 0) + 1;
  mapa.contadores[categoria] = n;
  const seudonimo = `[${categoria}_${n}${sufijoAnio(categoria, clave)}]`;
  mapa.entradas[clave] = seudonimo;
  return seudonimo;
}

/** Seudónimo con número propio que no se guarda en las entradas del mapa. */
function seudonimoSinMapa(mapa: MapaSeudonimos, categoria: Categoria): string {
  const n = (mapa.contadores[categoria] ?? 0) + 1;
  mapa.contadores[categoria] = n;
  return `[${categoria}_${n}]`;
}

function claveDe(texto: string, c: Candidato): string {
  return c.clave ?? `${c.categoria}|${normalizarValor(texto.slice(c.inicio, c.fin))}`;
}

/** Registra los seudónimos de los ganadores, en orden de aparición, y devuelve las entidades. */
function aEntidades(
  texto: string,
  ganadores: Candidato[],
  mapa: MapaSeudonimos,
): Entidad[] {
  return ganadores.map((c) => ({
    inicio: c.inicio,
    fin: c.fin,
    categoria: c.categoria,
    seudonimo: c.sinMapa
      ? seudonimoSinMapa(mapa, c.categoria)
      : seudonimoPara(mapa, c.categoria, claveDe(texto, c)),
  }));
}

/**
 * Un dato agregado a mano que solapa parcialmente algo detectado (o a otro agregado) se amplía al rango unión:
 * nunca debe quedar expuesto un trozo. Devuelve los agregados ya ampliados y sin solaparse entre sí.
 */
function ampliarForzadas(forzadas: Candidato[], automaticos: Candidato[]): Candidato[] {
  if (forzadas.length === 0) return forzadas;
  const orden = [...automaticos].sort((a, b) => a.inicio - b.inicio);
  const finMaximo = new Array<number>(orden.length);
  let acumulado = -1;
  for (let i = 0; i < orden.length; i++) {
    acumulado = Math.max(acumulado, orden[i].fin);
    finMaximo[i] = acumulado;
  }
  /** Primer índice cuyo fin acumulado supera `valor`. */
  const primerCon = (valor: number): number => {
    let lo = 0;
    let hi = orden.length;
    while (lo < hi) {
      const medio = (lo + hi) >> 1;
      if (finMaximo[medio] > valor) hi = medio;
      else lo = medio + 1;
    }
    return lo;
  };

  let actuales = forzadas.map((f) => ({ ...f }));
  for (let vuelta = 0; vuelta < 20; vuelta++) {
    let cambio = false;
    for (const f of actuales) {
      for (let i = primerCon(f.inicio); i < orden.length && orden[i].inicio < f.fin; i++) {
        const c = orden[i];
        if (c.fin <= f.inicio) continue;
        if (c.inicio < f.inicio) {
          f.inicio = c.inicio;
          cambio = true;
        }
        if (c.fin > f.fin) {
          f.fin = c.fin;
          cambio = true;
        }
      }
    }
    // Agregados que se tocan entre sí: se fusionan en el más largo.
    const porInicio = [...actuales].sort((a, b) => a.inicio - b.inicio || b.fin - a.fin);
    const fusionados: Candidato[] = [];
    for (const f of porInicio) {
      const ultimo = fusionados[fusionados.length - 1];
      if (ultimo && f.inicio < ultimo.fin) {
        const mayor = f.fin - f.inicio > ultimo.fin - ultimo.inicio ? f : ultimo;
        ultimo.categoria = mayor.categoria;
        if (f.fin > ultimo.fin) ultimo.fin = f.fin;
        cambio = true;
      } else {
        fusionados.push(f);
      }
    }
    actuales = fusionados;
    if (!cambio) break;
  }
  return actuales;
}

/** Entre dos entidades: el texto literal parecido a un seudónimo («[PERSONA_1]») se marca con ⟦ ⟧ para no confundirlo. */
const SEUDONIMO_LITERAL = /\[([A-Z_]{1,20}_\d{1,9}(?: \(\d{4}\))?)\]/g;
function neutralizarLiterales(tramo: string): string {
  return tramo.replace(SEUDONIMO_LITERAL, "⟦$1⟧");
}

/**
 * Un niño puede salir como PERSONA en una frase y como MENOR en otra («menor de edad DIEGO…» / «mi hijo DIEGO…»). Para que
 * la IA no crea que son dos personas, todas sus menciones comparten clave: la de MENOR, o la de PERSONA si el caso ya lo
 * tenía registrado solo así.
 */
function unificarMenores(texto: string, candidatos: Candidato[], mapa: MapaSeudonimos): Candidato[] {
  const esPersona = (c: Candidato): boolean =>
    (c.categoria === "PERSONA" || c.categoria === "MENOR") && !c.sinMapa && !(c.clave && esClaveDeEdad(c.clave));
  const valorDe = (c: Candidato): string =>
    c.clave ? c.clave.slice(c.clave.indexOf("|") + 1) : normalizarValor(texto.slice(c.inicio, c.fin));
  const menores = new Set(candidatos.filter((c) => c.categoria === "MENOR" && esPersona(c)).map(valorDe));
  return candidatos.map((c) => {
    if (!esPersona(c)) return c;
    const valor = valorDe(c);
    const registradoMenor = mapa.entradas[`MENOR|${valor}`] !== undefined;
    if (!registradoMenor && !menores.has(valor)) return c;
    const categoria: Categoria =
      !registradoMenor && mapa.entradas[`PERSONA|${valor}`] !== undefined ? "PERSONA" : "MENOR";
    return { ...c, categoria, clave: `${categoria}|${valor}` };
  });
}

/**
 * Motor de detección: función pura, sin acceso a la base ni a la red.
 * Entrada: texto + nombres conocidos del caso + mapa previo (+ ajustes del abogado).
 * Salida: entidades (solo posiciones y seudónimo), texto anónimo y mapa actualizado.
 * El mapa de salida solo gana los datos que quedan como entidades finales (sin entradas fantasma).
 */
export function anonimizar(entrada: EntradaMotor): SalidaMotor {
  const { texto } = entrada;
  const mapa = clonarMapa(entrada.mapa);
  const tn = normalizarIndexado(texto);
  const ctx: Contexto = {
    texto,
    tn,
    bloqueado: marcarToponimos(tn),
    nombresConocidos: entrada.nombresConocidos,
    cisConocidos: entrada.cisConocidos ?? [],
    documentoId: entrada.documentoId,
  };
  const noEsDato = new Set(mapa.noEsDato);
  const quitar = entrada.ajustes?.quitar ?? [];
  const forzadas: Candidato[] = (entrada.ajustes?.agregar ?? [])
    .filter((a) => a.inicio >= 0 && a.fin <= texto.length && a.fin > a.inicio)
    .map((a) => ({
      inicio: a.inicio,
      fin: a.fin,
      categoria: a.categoria,
      prioridad: -1,
      forzada: true,
    }));

  const permitido = (c: Candidato): boolean =>
    !noEsDato.has(`${c.categoria}|${normalizarValor(texto.slice(c.inicio, c.fin))}`) &&
    !quitar.some((q) => solapan(q, c));

  const detectados: Candidato[] = [
    ...detectarNombresConocidos(ctx),
    ...detectarCI(ctx),
    ...detectarCIsConocidos(ctx),
    ...detectarNIT(ctx),
    ...detectarCorreos(ctx),
    ...detectarTelefonos(ctx),
    ...detectarCuentas(ctx),
    ...detectarCausas(ctx),
    ...detectarMatriculas(ctx),
    ...detectarPlacas(ctx),
    ...detectarFechasNacimiento(ctx),
    ...detectarFechas(ctx),
    ...detectarMontos(ctx),
    ...detectarJuzgados(ctx),
    ...detectarInstituciones(ctx),
    ...detectarLugares(ctx),
    ...detectarDirecciones(ctx),
    ...detectarMenores(ctx),
    ...detectarPersonasPorDisparador(ctx),
    ...detectarPersonasPorEtiqueta(ctx),
    ...detectarPersonasEnMayusculas(ctx),
    ...detectarPersonasCapitalizadas(ctx),
  ].filter(permitido);

  const primeros = unificarMenores(texto, detectados, mapa).filter(permitido);

  // Primera pasada: sirve solo para saber qué valores ya están registrados (en una copia del mapa).
  const ampliadas1 = ampliarForzadas(forzadas, primeros);
  const ronda1 = resolverSolapamientos([...ampliadas1, ...primeros], texto.length);
  const provisional = clonarMapa(mapa);
  aEntidades(texto, ronda1, provisional);

  // Segunda pasada: todo valor ya registrado (de este u otros documentos o de los ajustes) se busca en todo el texto.
  const delMapa = unificarMenores(
    texto,
    [...detectarDelMapa(ctx, provisional), ...detectarAliasesDePersonas(ctx, provisional)],
    provisional,
  ).filter(permitido);
  const automaticos = [...primeros, ...delMapa];
  const ampliadas = ampliarForzadas(forzadas, automaticos);
  const finales = resolverSolapamientos([...ampliadas, ...automaticos], texto.length);
  // El mapa del caso recibe solo los ganadores finales.
  const entidades = aEntidades(texto, finales, mapa);

  let textoAnonimo = "";
  let cursor = 0;
  for (const e of entidades) {
    textoAnonimo += neutralizarLiterales(texto.slice(cursor, e.inicio)) + e.seudonimo;
    cursor = e.fin;
  }
  textoAnonimo += neutralizarLiterales(texto.slice(cursor));

  const cobertura: Record<string, number> = {};
  for (const e of entidades) {
    cobertura[e.categoria] = (cobertura[e.categoria] ?? 0) + 1;
  }
  return { entidades, textoAnonimo, mapa, cobertura };
}
