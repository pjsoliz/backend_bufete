import { APELLIDOS, CONECTORES, EXCLUIDOS, NOMBRES, SEDES_VISIBLES, TOPONIMOS } from "./diccionarios";
import { escaparRegExp, normalizarIndexado, normalizarValor } from "./normalizar";
import { esMesEnFecha, esPalabraComun } from "./palabras-comunes";
import { FORMA_SEUDONIMO, HallazgoResidual } from "./tipos";

/** «Amparo la presente demanda en…», «Amparo mi petición»: es el verbo, no el nombre. */
const AMPARO_VERBO = /^amparo[ \t]{1,8}(?:la|el|los|las|mi|esta|este|en|lo)(?![\p{L}\p{N}])/u;

const esNombreDelDiccionario = (norm: string): boolean => NOMBRES.has(norm) || APELLIDOS.has(norm);

/**
 * Escáner de riesgo residual: función pura sobre el TEXTO ANÓNIMO. Busca lo que el motor pudo dejar pasar:
 * secuencias de 5 o más dígitos, correos (`@`), teléfonos (`+591`, móviles de 8 dígitos), pares de palabras con
 * mayúscula inicial que no son términos jurídicos y nombres o apellidos del diccionario.
 * Ignora los seudónimos (`[PERSONA_1]`, `[FECHA_3 (2021)]`), los literales neutralizados (`⟦PERSONA_1⟧`), los
 * términos jurídicos y las capitales. Devuelve solo posiciones UTF-16 (`fin` exclusivo): nunca el valor.
 * Expresiones acotadas, sin cuantificadores ilimitados encadenados (ReDoS).
 */

// Solo la forma exacta con una categoría conocida: «[JUAN_PEREZ_1]» o «⟦Juan Pérez⟧» NO se ignoran.
const SEUDONIMO = new RegExp(`\\[${FORMA_SEUDONIMO}\\]`, "g");
const LITERAL = new RegExp(`⟦${FORMA_SEUDONIMO}⟧`, "g");
const CORREO = /[\p{L}\p{N}._%+-]{0,64}@[\p{L}\p{N}.-]{0,64}/gu;
const TELEFONO_PAIS = /\+[ \t]?591(?:[ \t-]?\(?\d\)?)?(?:[ \t-]?\d{3,4}){0,3}/gu;
const DIGITOS = /\d{5,}|\d{2,4}(?:[ /.-]\d{2,4}){2,}/gu;
const PALABRA = /\p{Lu}[\p{L}'’-]+/gu;
const SEPARADOR = /^[ \t]{1,8}$/;

/** Términos jurídicos y de trámite que, además de la lista del motor, no cuentan como nombres. */
const TERMINOS_EXTRA = new Set(
  "turno oficialia contencioso contenciosa conciliacion particion notarial registral cautelar cautelares otrosi ejecutivo ejecutiva coactivo nº nro secretaria casilla electronica solicita solicitud reduccion aumento provisional suma apersona observa monto responde contesta interpone".split(" "),
);

const SEDES = new RegExp(
  `(?<![\\p{L}\\p{N}])(?:${[...TOPONIMOS, ...SEDES_VISIBLES]
    .sort((a, b) => b.length - a.length)
    .map((t) => escaparRegExp(t).replace(/ /g, "[ \\t]{1,8}"))
    .join("|")})(?![\\p{L}\\p{N}])`,
  "gu",
);

function marcar(mascara: Uint8Array, regex: RegExp, texto: string): void {
  for (const m of texto.matchAll(regex)) {
    mascara.fill(1, m.index, m.index + m[0].length);
  }
}

/**
 * `seudonimosValidos` (opcional): los seudónimos del mapa del caso. Si se pasa, un seudónimo con forma correcta que no
 * está en el mapa se marca como riesgo (`SEUDONIMO_DESCONOCIDO`): pudo ser escrito a mano para colar un dato.
 * `descartados` (opcional): valores normalizados (`normalizarValor`) que el abogado descartó en este caso; un
 * `NOMBRE_PROBABLE` o `NOMBRE_DICCIONARIO` con exactamente ese valor no se devuelve. Los demás riesgos no se descartan.
 */
export function escanearRiesgoResidual(
  textoAnonimo: string,
  seudonimosValidos?: ReadonlySet<string>,
  descartados?: ReadonlySet<string>,
): HallazgoResidual[] {
  const largo = textoAnonimo.length;
  const tn = normalizarIndexado(textoAnonimo);
  const hallazgos: HallazgoResidual[] = [];

  // Zonas que no se examinan: seudónimos y literales neutralizados.
  const ignorado = new Uint8Array(largo);
  marcar(ignorado, SEUDONIMO, textoAnonimo);
  marcar(ignorado, LITERAL, textoAnonimo);
  // Capitales de departamento y «Bolivia»: visibles a propósito.
  const sedes = new Uint8Array(largo);
  marcar(sedes, SEDES, tn);

  if (seudonimosValidos) {
    for (const m of textoAnonimo.matchAll(SEUDONIMO)) {
      if (!seudonimosValidos.has(m[0])) {
        hallazgos.push({ categoria: "SEUDONIMO_DESCONOCIDO", inicio: m.index, fin: m.index + m[0].length });
      }
    }
  }

  const ocupado = new Uint8Array(largo);
  const libre = (inicio: number, fin: number): boolean => {
    for (let i = inicio; i < fin; i++) if (ignorado[i] === 1 || ocupado[i] === 1) return false;
    return true;
  };
  const agregar = (categoria: HallazgoResidual["categoria"], inicio: number, fin: number): void => {
    ocupado.fill(1, inicio, fin);
    hallazgos.push({ categoria, inicio, fin });
  };

  for (const m of textoAnonimo.matchAll(CORREO)) {
    if (m[0].includes("@") && libre(m.index, m.index + m[0].length)) {
      agregar("CORREO", m.index, m.index + m[0].length);
    }
  }
  for (const m of textoAnonimo.matchAll(TELEFONO_PAIS)) {
    if (libre(m.index, m.index + m[0].length)) agregar("TELEFONO", m.index, m.index + m[0].length);
  }
  for (const m of textoAnonimo.matchAll(DIGITOS)) {
    const fin = m.index + m[0].length;
    if (!libre(m.index, fin)) continue;
    const soloDigitos = m[0].replace(/\D/g, "");
    const esMovil = /^\d{8}$/.test(m[0]) && /^[67]/.test(soloDigitos);
    agregar(esMovil ? "TELEFONO" : "DIGITOS", m.index, fin);
  }

  // Palabras con mayúscula inicial: pares consecutivos fuera de los términos jurídicos y nombres del diccionario.
  const palabras: { inicio: number; fin: number; norm: string; valida: boolean; par: boolean; mayus: boolean; visible: boolean; excluida: boolean }[] = [];
  for (const m of textoAnonimo.matchAll(PALABRA)) {
    const fin = m.index + m[0].length;
    const norm = tn.slice(m.index, fin);
    const excluida = EXCLUIDOS.has(norm) || CONECTORES.has(norm) || TERMINOS_EXTRA.has(norm);
    let visible = true;
    for (let i = m.index; i < fin; i++) {
      if (ignorado[i] === 1 || sedes[i] === 1 || ocupado[i] === 1) {
        visible = false;
        break;
      }
    }
    // Una palabra en MAYÚSCULAS no forma pares por sí sola (títulos como «CAMARA WIFI»); si es un nombre o apellido
    // del diccionario sigue marcándose como NOMBRE_DICCIONARIO.
    const todoMayusculas = m[0] === m[0].toUpperCase();
    palabras.push({
      inicio: m.index,
      fin,
      norm,
      valida: !excluida && visible,
      par: !excluida && visible && !todoMayusculas,
      mayus: todoMayusculas,
      visible,
      excluida,
    });
  }
  const probables: { inicio: number; fin: number }[] = [];
  let tramo: { inicio: number; fin: number; norm: string }[] = [];
  const cerrar = (): void => {
    // Un tramo con una palabra común (cargo, título, término técnico, mes...) no es un nombre, salvo que otra
    // palabra del tramo sea un nombre o apellido del diccionario.
    const tramoComun =
      tramo.some((p) => esPalabraComun(p.norm)) && !tramo.some((p) => esNombreDelDiccionario(p.norm));
    if (tramo.length >= 2 && !tramoComun) {
      const inicio = tramo[0].inicio;
      const fin = tramo[tramo.length - 1].fin;
      probables.push({ inicio, fin });
      agregar("NOMBRE_PROBABLE", inicio, fin);
    }
    tramo = [];
  };
  for (let i = 0; i < palabras.length; i++) {
    const p = palabras[i];
    if (!p.par) {
      cerrar();
      continue;
    }
    const previa = tramo[tramo.length - 1];
    if (previa && !SEPARADOR.test(textoAnonimo.slice(previa.fin, p.inicio))) cerrar();
    tramo.push(p);
  }
  cerrar();

  // Secuencias de 2 o más palabras en MAYÚSCULAS («JUSTINA HUANCA TICONA») con al menos una que no sea término jurídico
  // ni palabra común. Los términos jurídicos solos («SEÑOR JUEZ», «POR TANTO», «CÓDIGO DE LAS FAMILIAS») no cuentan.
  {
    let corrida: typeof palabras = [];
    const cerrarMayus = (): void => {
      const sueltas = corrida.filter((p) => !p.excluida && !esPalabraComun(p.norm));
      // Con una sola palabra desconocida («KIT DE», «CAMARA WIFI») solo se marca si hay un nombre del diccionario o 3 o más.
      const cuenta = sueltas.length >= 3 || sueltas.some((p) => esNombreDelDiccionario(p.norm));
      if (corrida.length >= 2 && cuenta) {
        const a = corrida[0].inicio;
        const b = corrida[corrida.length - 1].fin;
        if (libre(a, b)) {
          probables.push({ inicio: a, fin: b });
          agregar("NOMBRE_PROBABLE", a, b);
        }
      }
      corrida = [];
    };
    for (const p of palabras) {
      if (!p.mayus || !p.visible) {
        cerrarMayus();
        continue;
      }
      const previa = corrida[corrida.length - 1];
      if (previa && !SEPARADOR.test(textoAnonimo.slice(previa.fin, p.inicio))) cerrarMayus();
      corrida.push(p);
    }
    cerrarMayus();
  }

  for (const p of palabras) {
    if (!p.valida || p.norm.length < 3) continue;
    if (!esNombreDelDiccionario(p.norm)) continue;
    if (esMesEnFecha(tn, p.inicio, p.fin)) continue;
    if (AMPARO_VERBO.test(tn.slice(p.inicio, p.inicio + 30)) && textoAnonimo[p.inicio + 1] === "m") continue;
    if (probables.some((r) => r.inicio <= p.inicio && p.fin <= r.fin)) continue;
    agregar("NOMBRE_DICCIONARIO", p.inicio, p.fin);
  }

  const vigentes = descartados && descartados.size > 0
    ? hallazgos.filter(
        (h) =>
          !((h.categoria === "NOMBRE_PROBABLE" || h.categoria === "NOMBRE_DICCIONARIO") &&
            descartados.has(normalizarValor(textoAnonimo.slice(h.inicio, h.fin)))),
      )
    : hallazgos;
  return vigentes.sort((a, b) => a.inicio - b.inicio || a.fin - b.fin);
}
