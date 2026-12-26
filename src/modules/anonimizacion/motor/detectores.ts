import {
  APELLIDOS,
  CONECTORES,
  EXCLUIDOS,
  NOMBRES,
  TOPONIMOS,
} from "./diccionarios";
import { escaparRegExp, normalizarValor } from "./normalizar";
import { esMesEnFecha } from "./palabras-comunes";
import {
  Candidato,
  Categoria,
  Contexto,
  MARCA_EDAD,
  MapaSeudonimos,
  esClaveDeEdad,
} from "./tipos";

/** Prioridad en empates de longitud: menor número gana. */
export const P = {
  conocido: 0,
  ci: 1,
  nit: 2,
  correo: 3,
  telefono: 4,
  cuenta: 5,
  causa: 6,
  matricula: 7,
  placa: 8,
  fechaNac: 9,
  fecha: 10,
  monto: 11,
  juzgado: 12,
  institucion: 13,
  direccion: 14,
  lugar: 15,
  menor: 16,
  personaDisparador: 17,
  personaMayusculas: 18,
  personaCapitalizada: 19,
  mapa: 20,
} as const;

export const IZQ = "(?<![\\p{L}\\p{N}])";
export const DER = "(?![\\p{L}\\p{N}])";
const NUM = "(?:n[°º.]?|nro\\.?|numero)";
/** Separador entre palabras de un valor: acotado, para no encadenar cuantificadores ilimitados (ReDoS). */
export const ESP = "\\s{1,8}";
const DEPTO =
  "(?:lp|cb|sc|or|pt|ch|tj|be|pd|la paz|cochabamba|santa cruz|oruro|potosi|chuquisaca|tarija|beni|pando)";

export function candidato(
  inicio: number,
  fin: number,
  categoria: Categoria,
  prioridad: number,
  clave?: string,
): Candidato {
  return { inicio, fin, categoria, prioridad, clave };
}

/** Marca con 1 los topónimos del texto. */
export function marcarToponimos(tn: string): Uint8Array {
  const bloqueado = new Uint8Array(tn.length);
  const re = new RegExp(
    `${IZQ}(?:${TOPONIMOS.map((t) => escaparRegExp(t).replace(/ /g, ESP)).join("|")})${DER}`,
    "gu",
  );
  for (const m of tn.matchAll(re)) {
    bloqueado.fill(1, m.index, m.index + m[0].length);
  }
  return bloqueado;
}

/* ------------------------------------------------------------------ */
/* Datos estructurados                                                 */
/* ------------------------------------------------------------------ */

export function detectarCI(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}(?<pre>(?:c\\.?\\s?i\\.?|cedula(?:\\s{1,5}de\\s{1,5}identidad)?)\\s{0,5}(?:${NUM}\\s{0,5})?(?:[:.]\\s{0,5})?)?` +
      `(?<num>\\d{5,9})(?<comp>\\s?-\\s?(?:\\d[a-z]|[a-z]\\d?))?` +
      `(?<ext>\\s?(?:expedido\\s{1,5}en\\s{1,5})?${DEPTO})?${DER}`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const g = m.groups ?? {};
    if (!g.pre && !g.comp && !g.ext) continue;
    const inicio = m.index + (g.pre ? g.pre.length : 0);
    salida.push(candidato(inicio, m.index + m[0].length, "CI", P.ci));
  }
  return salida;
}

/**
 * CI de los clientes del caso (dato conocido): se busca el número solo (con separadores opcionales) y, si lo sigue, su
 * extensión. Complementa a `detectarCI`, que exige «C.I.», un complemento o una extensión.
 */
export function detectarCIsConocidos(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  for (const ci of ctx.cisConocidos) {
    const digitos = numeroBaseCI(ci);
    if (digitos.length < 5 || digitos.length > 12) continue;
    const re = new RegExp(`${IZQ}${[...digitos].join("[ .-]?")}(?:\\s?-\\s?(?:\\d[a-z]|[a-z]\\d?))?(?:\\s?${DEPTO})?${DER}`, "gu");
    for (const m of ctx.tn.matchAll(re)) salida.push(candidato(m.index, m.index + m[0].length, "CI", P.ci));
  }
  return salida;
}

/** Número base de una CI guardada: los dígitos antes del primer guion o letra («1234567-1B» da «1234567»). */
export function numeroBaseCI(ci: string): string {
  const m = /\d[\d .]*/.exec(ci);
  return m ? m[0].replace(/\D/g, "") : "";
}

export function detectarNIT(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}nit(?:\\s{1,5}es)?\\s{0,5}(?:[:.]\\s{0,5})?(?:${NUM}\\s{0,5}(?:[:.]\\s{0,5})?)?(?<num>\\d[\\d-]{4,14}\\d)`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const num = m.groups?.num ?? "";
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "NIT", P.nit));
  }
  return salida;
}

export function detectarCorreos(ctx: Contexto): Candidato[] {
  const re = /(?<![\p{L}\p{N}._%+-])[a-z0-9._%+-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}(?![\p{L}\p{N}])/gu;
  return [...ctx.tn.matchAll(re)].map((m) =>
    candidato(m.index, m.index + m[0].length, "CORREO", P.correo),
  );
}

export function detectarTelefonos(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  const patrones = [
    // Móvil con o sin prefijo de país: 71234567, 7123 4567, +591 71234567.
    `${IZQ}(?:\\+\\s?591[\\s-]?|591[\\s-]?)?[67](?:\\d{3}[\\s-]?\\d{4}|[\\s-]\\d{7})${DER}`,
    // Fijo con prefijo de país: +591 (2) 2123456.
    `${IZQ}(?:\\+\\s?591|591)[\\s-]?\\(?[2-4]\\)?[\\s-]?\\d{7}${DER}`,
  ];
  for (const patron of patrones) {
    for (const m of ctx.tn.matchAll(new RegExp(patron, "gu"))) {
      salida.push(candidato(m.index, m.index + m[0].length, "TELEFONO", P.telefono));
    }
  }
  // Fijo tras una palabra clave: «Tel. (2) 2123456», «teléfono 4412345».
  const conClave = new RegExp(
    `${IZQ}(?:telefonos?|tel\\.?|telf\\.?|cel\\.?|celular|fono|whatsapp|contacto)\\s{0,5}(?:[:.]\\s{0,5})?(?<num>(?:\\(?[2-4]\\)?[\\s-]?)?\\d{6,8})${DER}`,
    "gu",
  );
  for (const m of ctx.tn.matchAll(conClave)) {
    const num = m.groups?.num ?? "";
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "TELEFONO", P.telefono));
  }
  return salida;
}

export function detectarCuentas(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}cuenta[^\\d\\n]{0,40}?(?<num>\\d[\\d -]{8,26}\\d)${DER}`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const num = m.groups?.num ?? "";
    const digitos = num.replace(/\D/g, "").length;
    if (digitos < 10 || digitos > 20) continue;
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "CUENTA", P.cuenta));
  }
  return salida;
}

export function detectarCausas(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}(?:nurej\\s{0,5}(?:[:.]\\s{0,5})?(?:${NUM}\\s{0,5})?|(?:causa|expediente|exp\\.?|caso)\\s{0,5}${NUM}\\s{0,5}(?:[:.]\\s{0,5})?)(?<num>\\d[\\d./-]{0,60}\\d)`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const num = m.groups?.num ?? "";
    if (num.length < 3) continue;
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "CAUSA", P.causa));
  }
  // «causa 1234/2023» sin «Nº»: solo con forma número/año (evita «causa 5 días»).
  const sinNum = new RegExp(
    `${IZQ}causa\\s{0,5}[:.]?\\s{0,5}(?<num>\\d{1,8}/(?:19|20)\\d{2})${DER}`,
    "gu",
  );
  for (const m of ctx.tn.matchAll(sinNum)) {
    const num = m.groups?.num ?? "";
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "CAUSA", P.causa));
  }
  return salida;
}

export function detectarMatriculas(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}matricula(?:\\s{1,5}computarizada)?\\s{0,5}(?:${NUM}\\s{0,5})?(?:[:.]\\s{0,5})?(?<num>\\d[\\d./-]{0,60}\\d)`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const num = m.groups?.num ?? "";
    if (num.length < 4) continue;
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - num.length, fin, "MATRICULA", P.matricula));
  }
  return salida;
}

const SIN_PLACA = new Set(
  "del los las por que sin con una uno mes dias dia anos ano mas pro".split(" "),
);

export function detectarPlacas(ctx: Contexto): Candidato[] {
  // Se busca en el original: las letras de una placa van en mayúsculas.
  const re = /(?<![\p{L}\p{N}])\d{3,4}[ -]?[A-Z]{3}(?![\p{L}\p{N}])/gu;
  const salida: Candidato[] = [];
  for (const m of ctx.texto.matchAll(re)) {
    const letras = m[0].slice(-3).toLowerCase();
    if (SIN_PLACA.has(letras)) continue;
    salida.push(candidato(m.index, m.index + m[0].length, "PLACA", P.placa));
  }
  return salida;
}

const FECHA =
  "(?:\\d{1,2}\\s{0,3}[/.-]\\s{0,3}\\d{1,2}\\s{0,3}[/.-]\\s{0,3}\\d{2,4}|\\d{1,2}\\s{1,5}de\\s{1,5}[a-z]{3,12}\\s{1,5}(?:de|del)\\s{1,5}\\d{4})";

export function detectarFechasNacimiento(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}(?:nacid[oa]|nacio|nacimiento|f\\.\\s{0,3}de\\s{0,3}nac\\.?)[^\\d\\n]{0,50}?(?<fecha>${FECHA})${DER}`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const fecha = m.groups?.fecha ?? "";
    const fin = m.index + m[0].length;
    salida.push(candidato(fin - fecha.length, fin, "FECHA_NAC", P.fechaNac));
  }
  return salida;
}

const ABREVIATURAS = new Set(
  "nro no n num av avda c urb edif dpto depto esq psje mz".split(" "),
);
const CONTINUA_DIRECCION =
  /^(?:zona|barrio|urb|calle|av|avenida|nro|n[°º]|no\.|edificio|edif|piso|dpto|depto|departamento|esq|esquina|casa|lote|manzano|mz|numero|\d)/;

function finDireccion(ctx: Contexto, desde: number): number {
  const { tn, texto } = ctx;
  const limite = Math.min(texto.length, desde + 160);
  let i = desde;
  while (i < limite) {
    const c = texto[i];
    if (c === "\n" || c === "\r" || c === ";" || c === ")" || c === ":" || c === "(") {
      break;
    }
    if (c === ".") {
      const previa = /([a-z]+)$/.exec(tn.slice(Math.max(0, i - 6), i));
      const siguienteDigito = /\d/.test(tn[i + 1] ?? "");
      if (!(previa && ABREVIATURAS.has(previa[1])) && !siguienteDigito) break;
    }
    if (c === ",") {
      const resto = tn.slice(i + 1, i + 25).trimStart();
      if (!CONTINUA_DIRECCION.test(resto)) break;
    }
    i++;
  }
  while (i > desde && /[\s,]/.test(texto[i - 1])) i--;
  return i;
}

export function detectarDirecciones(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}(?:(?<clave>calle|c\\.|av\\.|avenida|avda\\.?|zona|barrio|urb\\.|urbanizacion|pasaje|psje\\.?)|(?<dom>domicilio\\s{1,5}(?:real\\s{1,5}|procesal\\s{1,5}|legal\\s{1,5})?(?:en|ubicado\\s{1,5}en|sito\\s{1,5}en)))`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const finClave = m.index + m[0].length;
    let inicioContenido = finClave;
    while (/[ \t]/.test(ctx.texto[inicioContenido] ?? "")) inicioContenido++;
    const primero = ctx.texto[inicioContenido] ?? "";
    // Evita «la calle» o «en la zona»: tras la clave debe venir un nombre propio o un número.
    if (!/[\p{Lu}\d]/u.test(primero)) continue;
    const inicio = m.groups?.dom ? inicioContenido : m.index;
    const fin = finDireccion(ctx, inicioContenido);
    if (fin - inicioContenido < 2) continue;
    salida.push(candidato(inicio, fin, "DIRECCION", P.direccion));
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* Nombres                                                             */
/* ------------------------------------------------------------------ */

interface Lectura {
  fin: number;
  /** Palabras y conectores normalizados, en orden. */
  tokens: string[];
  palabras: number;
}

const PALABRA = /\p{Lu}[\p{L}'’-]*/uy;
const CONECTOR = /(?:del|de las|de los|de la|de)[ \t]+/y;
const ESPACIOS = /[ \t ]+/y;

function leerPalabra(ctx: Contexto, pos: number): string | null {
  PALABRA.lastIndex = pos;
  const m = PALABRA.exec(ctx.texto);
  if (!m) return null;
  const palabra = m[0].replace(/[-'’]+$/, "");
  const norm = ctx.tn.slice(pos, pos + palabra.length);
  if (palabra.length < 2 || EXCLUIDOS.has(norm) || ctx.bloqueado[pos] === 1) {
    return null;
  }
  return palabra;
}

/** Lee de 1 a 5 palabras con inicial mayúscula (con conectores intermedios) desde `desde`. */
function leerNombre(ctx: Contexto, desde: number): Lectura | null {
  const tokens: string[] = [];
  let palabras = 0;
  let fin = desde;
  let pos = desde;
  while (palabras < 5) {
    const palabra = leerPalabra(ctx, pos);
    if (!palabra) break;
    tokens.push(ctx.tn.slice(pos, pos + palabra.length));
    palabras++;
    fin = pos + palabra.length;
    ESPACIOS.lastIndex = fin;
    const esp = ESPACIOS.exec(ctx.texto);
    if (!esp) break;
    const p = fin + esp[0].length;
    CONECTOR.lastIndex = p;
    const con = CONECTOR.exec(ctx.tn);
    if (con) {
      const p2 = p + con[0].length;
      if (leerPalabra(ctx, p2)) {
        tokens.push(con[0].trim());
        pos = p2;
        continue;
      }
    }
    pos = p;
  }
  return palabras > 0 ? { fin, tokens, palabras } : null;
}

const enLista = (token: string): boolean =>
  NOMBRES.has(token) || APELLIDOS.has(token);

const DISPARADORES_PERSONA =
  "senor(?:a|es|as)?|sr\\.?|sra\\.?|srta\\.?|don|dona|dr\\.?|dra\\.?|lic\\.?|ing\\.?|demandante|demandad[oa]|conyuge|esposo|esposa|padre|madre|ciudadan[oa]|apoderad[oa]|testigo";

export function detectarPersonasPorDisparador(ctx: Contexto): Candidato[] {
  const re = new RegExp(`${IZQ}(?:${DISPARADORES_PERSONA})(?![\\p{L}\\p{N}])`, "gu");
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    let pos = m.index + m[0].length;
    while (/[ \t:,]/.test(ctx.texto[pos] ?? "")) pos++;
    const lectura = leerNombre(ctx, pos);
    if (!lectura) continue;
    if (lectura.palabras < 2 && !lectura.tokens.some(enLista)) continue;
    salida.push(candidato(pos, lectura.fin, "PERSONA", P.personaDisparador));
  }
  return salida;
}

/* Etiquetas de formulario («Cliente: Sonia») y tratamientos con un solo nombre («Sr. Pérez», «Doña Sonia»). */
const ETIQUETAS_FORMULARIO =
  "cliente|nombre(?:[ \\t]{1,3}completo)?|senor(?:\\(a\\)|a)?|sr\\.|sra\\.|atencion|a[ \\t]{1,3}nombre[ \\t]{1,3}de|solicitante|demandante|demandad(?:o\\(a\\)|[oa])|beneficiari[oa]";
const TRATAMIENTOS = "senor|senora|sr\\.?|sra\\.?|don|dona";
/** Cargos o palabras que siguen a una etiqueta o tratamiento sin ser un nombre propio. */
const NO_NOMBRE_ETIQUETA = new Set(
  "director directora gerente presidente presidenta secretario secretaria representante estimado estimada cliente fiscal jefe jefa vocal agente".split(
    " ",
  ),
);
const HUECO = /[ \t]{0,20}/y;
const HUECO_NOMBRE = /[ \t]{1,8}/y;
const SIGUE_ETIQUETA = /[ \t]{0,3}:/y;

/** Lee de 1 a 5 palabras con inicial mayúscula; se detiene antes de otra etiqueta («Fecha:») en la misma línea. */
function leerNombreEtiquetado(ctx: Contexto, desde: number): number | null {
  let fin = -1;
  let palabras = 0;
  let pos = desde;
  while (palabras < 5) {
    const palabra = leerPalabra(ctx, pos);
    if (!palabra) break;
    const finPalabra = pos + palabra.length;
    SIGUE_ETIQUETA.lastIndex = finPalabra;
    if (SIGUE_ETIQUETA.test(ctx.texto)) break;
    if (palabras === 0 && NO_NOMBRE_ETIQUETA.has(ctx.tn.slice(pos, finPalabra))) break;
    palabras++;
    fin = finPalabra;
    HUECO_NOMBRE.lastIndex = fin;
    const esp = HUECO_NOMBRE.exec(ctx.texto);
    if (!esp) break;
    pos = fin + esp[0].length;
    CONECTOR.lastIndex = pos;
    const con = CONECTOR.exec(ctx.tn);
    if (con && leerPalabra(ctx, pos + con[0].length)) pos += con[0].length;
  }
  return palabras > 0 ? fin : null;
}

/** «Cliente: Sonia», «Nombre completo: Rosa Quispe», «Sr. Pérez», «Doña Sonia»: se anonimiza como PERSONA. */
export function detectarPersonasPorEtiqueta(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  const patrones = [
    new RegExp(`${IZQ}(?:${ETIQUETAS_FORMULARIO})[ \\t]{0,3}:`, "gu"),
    new RegExp(`${IZQ}(?:${TRATAMIENTOS})(?![\\p{L}\\p{N}])[ \\t]{0,3}:?`, "gu"),
  ];
  for (const re of patrones) {
    for (const m of ctx.tn.matchAll(re)) {
      const despues = m.index + m[0].length;
      HUECO.lastIndex = despues;
      const hueco = HUECO.exec(ctx.texto);
      const pos = despues + (hueco ? hueco[0].length : 0);
      const fin = leerNombreEtiquetado(ctx, pos);
      if (fin !== null) salida.push(candidato(pos, fin, "PERSONA", P.personaDisparador));
    }
  }
  return salida;
}

export function detectarPersonasEnMayusculas(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  const corrida = /\p{Lu}{2,}(?:[ \t]+\p{Lu}{2,})*/gu;
  for (const m of ctx.texto.matchAll(corrida)) {
    const palabras: { inicio: number; fin: number; norm: string }[] = [];
    for (const p of m[0].matchAll(/\p{Lu}{2,}/gu)) {
      const inicio = m.index + p.index;
      palabras.push({
        inicio,
        fin: inicio + p[0].length,
        norm: ctx.tn.slice(inicio, inicio + p[0].length),
      });
    }
    let tramo: typeof palabras = [];
    const cerrar = () => {
      while (tramo.length > 0 && CONECTORES.has(tramo[0].norm)) tramo.shift();
      while (tramo.length > 0 && CONECTORES.has(tramo[tramo.length - 1].norm)) {
        tramo.pop();
      }
      const nombres = tramo.filter((t) => !CONECTORES.has(t.norm));
      if (
        nombres.length >= 2 &&
        nombres.length <= 5 &&
        nombres.some((t) => enLista(t.norm))
      ) {
        salida.push(
          candidato(
            tramo[0].inicio,
            tramo[tramo.length - 1].fin,
            "PERSONA",
            P.personaMayusculas,
          ),
        );
      }
      tramo = [];
    };
    for (const p of palabras) {
      const roto = EXCLUIDOS.has(p.norm) || ctx.bloqueado[p.inicio] === 1;
      if (roto) cerrar();
      else tramo.push(p);
    }
    cerrar();
  }
  return salida;
}

export function detectarPersonasCapitalizadas(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  let hasta = 0;
  for (const m of ctx.texto.matchAll(/\p{Lu}\p{Ll}[\p{L}'’-]*/gu)) {
    if (m.index < hasta) continue;
    const lectura = leerNombre(ctx, m.index);
    if (!lectura) continue;
    if (lectura.palabras >= 2 && lectura.tokens.some(enLista)) {
      salida.push(candidato(m.index, lectura.fin, "PERSONA", P.personaCapitalizada));
      hasta = lectura.fin;
    }
  }
  return salida;
}

const DISPARADORES_MENOR =
  "menor|menores|hij[oa]s?|nin[oa]s?|adolescentes?|infante";
const EDAD = /^\s{0,5}[,(]?\s{0,5}(?:de\s{1,5})?(\d{1,2})\s{1,5}anos(?:\s{1,5}de\s{1,5}edad)?/;

export function detectarMenores(ctx: Contexto): Candidato[] {
  const re = new RegExp(`${IZQ}(?:${DISPARADORES_MENOR})(?![\\p{L}\\p{N}])`, "gu");
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    let pos = m.index + m[0].length;
    for (let n = 0; n < 4; n++) {
      while (/[ \t:,]/.test(ctx.texto[pos] ?? "")) pos++;
      const lectura = leerNombre(ctx, pos);
      if (!lectura) break;
      salida.push(candidato(pos, lectura.fin, "MENOR", P.menor));
      const resto = ctx.tn.slice(lectura.fin, lectura.fin + 40);
      const edad = EDAD.exec(resto);
      if (edad) {
        const inicioEdad = lectura.fin + edad[0].indexOf(edad[1]);
        // «plazo de 8 años» en otro sitio no debe reemplazarse: la clave se liga al documento y la posición
        // (estable entre recálculos) y `detectarDelMapa` no la busca como valor. Sin documento: número propio.
        const base = candidato(inicioEdad, lectura.fin + edad[0].length, "MENOR", P.menor);
        // La clave solo es fiable si la normalización conservó las posiciones y ahí está de verdad la cifra.
        const posicionesFiables =
          ctx.tn.length === ctx.texto.length &&
          /^\d{1,2}$/.test(ctx.texto.slice(inicioEdad, inicioEdad + edad[1].length));
        const clave = ctx.documentoId ? `MENOR${MARCA_EDAD}${ctx.documentoId}:${inicioEdad}` : null;
        salida.push(
          clave !== null && posicionesFiables && esClaveDeEdad(clave)
            ? { ...base, clave }
            : { ...base, sinMapa: true },
        );
      }
      const union = /^[ \t]*(?:,|\by\b|\be\b)[ \t]*/.exec(resto);
      if (!union) break;
      pos = lectura.fin + union[0].length;
    }
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* Nombres que el sistema ya conoce                                    */
/* ------------------------------------------------------------------ */

/** Tope de variantes derivadas de un solo nombre. */
export const MAX_VARIANTES_POR_NOMBRE = 20;
/** Tope de palabras de un nombre que se usan para derivar variantes. */
const MAX_PALABRAS_VARIANTES = 8;
/** Títulos que a veces se guardan dentro del nombre («Abg. Ana Rojas»): no identifican a nadie por sí solos. */
const TITULOS = /^(?:abg|abog|dr|dra|lic|ing|sr|sra|srta|don|dona)\.?$/;
/** Tope de personas del mapa cuyas variantes se buscan como alias. */
export const MAX_PERSONAS_ALIAS = 500;
/** Cuántas alternativas se agrupan en una sola expresión regular. */
const TAM_LOTE = 150;

/**
 * Variantes de un nombre completo: subsecuencias contiguas de 2+ palabras (las más largas primero), pares de
 * palabras no contiguas («Rosa Mamani» para «Rosa Elena Mamani Quispe») y palabras sueltas de 3+ letras.
 * En modo estricto no se incluyen como sueltas las que son nombres de pila frecuentes.
 * Como máximo `MAX_VARIANTES_POR_NOMBRE`, con ese orden de preferencia.
 */
function variantesDe(
  nombre: string,
  estricto: boolean,
): { variante: string; suelta: boolean }[] {
  const tokens = normalizarValor(nombre)
    .split(" ")
    .filter((t) => t !== "" && !TITULOS.test(t))
    .slice(0, MAX_PALABRAS_VARIANTES);
  const vistas = new Set<string>();
  const contiguas: { variante: string; suelta: boolean }[] = [];
  const pares: { variante: string; suelta: boolean }[] = [];
  const sueltas: { variante: string; suelta: boolean }[] = [];
  const agregar = (
    lista: { variante: string; suelta: boolean }[],
    variante: string,
    suelta: boolean,
  ) => {
    if (vistas.has(variante)) return;
    vistas.add(variante);
    lista.push({ variante, suelta });
  };
  for (let i = 0; i < tokens.length; i++) {
    for (let j = i + 1; j <= tokens.length; j++) {
      const parte = tokens.slice(i, j);
      if (CONECTORES.has(parte[0]) || CONECTORES.has(parte[parte.length - 1])) {
        continue;
      }
      if (parte.length === 1) {
        const t = parte[0];
        if (t.length >= 3 && !EXCLUIDOS.has(t) && !(estricto && NOMBRES.has(t))) {
          agregar(sueltas, t, true);
        }
      } else {
        agregar(contiguas, parte.join(" "), false);
      }
    }
  }
  const palabras = tokens.filter((t) => !CONECTORES.has(t));
  for (let i = 0; i < palabras.length; i++) {
    for (let j = i + 1; j < palabras.length; j++) {
      agregar(pares, `${palabras[i]} ${palabras[j]}`, false);
    }
  }
  contiguas.sort((a, b) => b.variante.length - a.variante.length);
  return [...contiguas, ...pares, ...sueltas].slice(0, MAX_VARIANTES_POR_NOMBRE);
}

interface ItemVariante {
  variante: string;
  suelta: boolean;
  clave: string;
}

function categoriaDeClave(clave: string): Categoria {
  return clave.slice(0, clave.indexOf("|")) as Categoria;
}

/** Busca por lotes (una alternancia por lote, las más largas primero) las variantes en el texto. */
function candidatosDeVariantes(
  ctx: Contexto,
  items: ItemVariante[],
  prioridad: number,
): Candidato[] {
  const porVariante = new Map<string, ItemVariante>();
  for (const item of items) {
    if (!porVariante.has(item.variante)) porVariante.set(item.variante, item);
  }
  const variantes = [...porVariante.keys()].sort((a, b) => b.length - a.length);
  const salida: Candidato[] = [];
  for (let i = 0; i < variantes.length; i += TAM_LOTE) {
    const grupo = variantes.slice(i, i + TAM_LOTE);
    const re = new RegExp(
      `${IZQ}(?:${grupo.map((v) => escaparRegExp(v).replace(/ /g, ESP)).join("|")})${DER}`,
      "gu",
    );
    for (const m of ctx.tn.matchAll(re)) {
      const item = porVariante.get(m[0].replace(/\s+/g, " "));
      if (!item) continue;
      // Una palabra suelta (solo un apellido o un nombre) exige inicial mayúscula en el original.
      if (item.suelta && !/\p{Lu}/u.test(ctx.texto[m.index])) continue;
      // «Julio 2021» o «15 de julio» es un mes, aunque «Julio» sea también un nombre de pila conocido.
      if (item.suelta && esMesEnFecha(ctx.tn, m.index, m.index + m[0].length)) continue;
      salida.push(
        candidato(m.index, m.index + m[0].length, categoriaDeClave(item.clave), prioridad, item.clave),
      );
    }
  }
  return salida;
}

export function detectarNombresConocidos(ctx: Contexto): Candidato[] {
  const items: ItemVariante[] = [];
  for (const nombre of ctx.nombresConocidos) {
    const canonico = normalizarValor(nombre);
    if (canonico.length < 3) continue;
    const clave = `PERSONA|${canonico}`;
    for (const { variante, suelta } of variantesDe(nombre, false)) {
      items.push({ variante, suelta, clave });
    }
  }
  return candidatosDeVariantes(ctx, items, P.conocido);
}

/**
 * Personas ya registradas en el mapa con 3+ palabras («Juan Carlos Pérez Condori»): sus variantes
 * («Juan Pérez», «Pérez») reciben el mismo seudónimo, salvo que la variante sirva a dos personas distintas.
 * Se usan como máximo `MAX_PERSONAS_ALIAS` personas del mapa.
 */
export function detectarAliasesDePersonas(
  ctx: Contexto,
  mapa: MapaSeudonimos,
): Candidato[] {
  const valorDe = (clave: string): string => clave.slice(clave.indexOf("|") + 1);
  const todas = Object.keys(mapa.entradas).filter(
    (k) => k.startsWith("PERSONA|") || (k.startsWith("MENOR|") && !esClaveDeEdad(k)),
  );
  const propios = new Set(todas.map(valorDe));
  const claves = todas.slice(0, MAX_PERSONAS_ALIAS);
  const duenos = new Map<string, Set<string>>();
  const sueltas = new Map<string, boolean>();
  for (const clave of claves) {
    const valor = valorDe(clave);
    const palabras = valor.split(" ").filter((t) => !CONECTORES.has(t));
    if (palabras.length < 3) continue;
    for (const { variante, suelta } of variantesDe(valor, true)) {
      if (propios.has(variante)) continue;
      const set = duenos.get(variante) ?? new Set<string>();
      set.add(clave);
      duenos.set(variante, set);
      sueltas.set(variante, suelta);
    }
  }
  const items: ItemVariante[] = [];
  for (const [variante, set] of duenos) {
    if (set.size !== 1) continue;
    const [clave] = [...set];
    items.push({ variante, suelta: sueltas.get(variante) === true, clave });
  }
  return candidatosDeVariantes(ctx, items, P.mapa);
}

/* ------------------------------------------------------------------ */
/* Valores ya registrados en el mapa del caso                          */
/* ------------------------------------------------------------------ */

/** Busca en el texto los valores que el mapa del caso ya conoce (de otros documentos o de ajustes). */
export function detectarDelMapa(ctx: Contexto, mapa: MapaSeudonimos): Candidato[] {
  const porValor = new Map<string, string>();
  for (const clave of Object.keys(mapa.entradas)) {
    if (esClaveDeEdad(clave)) continue;
    const valor = clave.slice(clave.indexOf("|") + 1);
    if (valor && !porValor.has(valor)) porValor.set(valor, clave);
  }
  // Las más largas primero: la alternancia toma la primera que encaje.
  const valores = [...porValor.keys()].sort((a, b) => b.length - a.length);
  const salida: Candidato[] = [];
  for (let i = 0; i < valores.length; i += TAM_LOTE) {
    const grupo = valores.slice(i, i + TAM_LOTE);
    const re = new RegExp(
      `${IZQ}(?:${grupo.map((v) => escaparRegExp(v).replace(/ /g, ESP)).join("|")})${DER}`,
      "gu",
    );
    for (const m of ctx.tn.matchAll(re)) {
      const clave = porValor.get(m[0].replace(/\s+/g, " "));
      if (!clave) continue;
      if (esMesEnFecha(ctx.tn, m.index, m.index + m[0].length)) continue;
      salida.push(
        candidato(m.index, m.index + m[0].length, categoriaDeClave(clave), P.mapa, clave),
      );
    }
  }
  return salida;
}
