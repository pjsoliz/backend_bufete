import {
  DESCRIPTORES_JUZGADO,
  EXCLUIDOS,
  LUGARES,
  ORDINALES,
  PALABRAS_DEBILES_INSTITUCION,
  SEDES_VISIBLES,
  TOPONIMOS,
} from "./diccionarios";
import { candidato, DER, ESP, IZQ, P } from "./detectores";
import { escaparRegExp } from "./normalizar";
import { Candidato, Contexto } from "./tipos";

/*
 * Categorías ampliadas (Fase 5): FECHA, MONTO, JUZGADO, INSTITUCION y LUGAR.
 * Mismas reglas que el resto del motor: expresiones acotadas (sin `\s*` encadenados), índices UTF-16 sobre el
 * texto original y lectura de palabras con tramos de espacios `{1,8}`.
 */

/* ------------------------------------------------------------------ */
/* Lectura de palabras                                                 */
/* ------------------------------------------------------------------ */

interface Token {
  inicio: number;
  fin: number;
  /** Normalizado (minúsculas, sin tildes). */
  norm: string;
  /** Empieza con mayúscula en el texto original. */
  mayus: boolean;
}

const TOKEN = /[\p{L}\p{N}°º]+/uy;
const HUECO = /[ \t]{1,8}/y;
const HUECO_CON_GUION = /[ \t]{1,8}(?:[-–—][ \t]{1,8})?/y;
const ES_MAYUS = /\p{Lu}/u;
const ARTICULOS = new Set(["el", "la", "los", "las"]);
const CONECTORES_NOMBRE = new Set(["de", "del", "la", "las", "los"]);
const CONECTORES_EMPRESA = new Set([...CONECTORES_NOMBRE, "el", "y", "e", "&"]);
const CONECTORES_DENOMINACION = new Set(["de", "del", "la", "las", "los", "el", "en"]);
const ABREVIATURAS_NUMERO = new Set(["n", "nro", "no", "num"]);
const MARCADOR_NUMERO = /^(?:n[°º]?|nro|no[°º]?|num|numero)$/;
const NUMERO = /^(?:\d{1,3}(?:[°º]|ro|do|er|to|vo|mo|ra|da|a|o)?|(?:n[°º]|nro|no)\d{1,3})$/;
const NUMERO_SUELTO = /^\d{1,4}$/;

function leerToken(ctx: Contexto, pos: number): Token | null {
  TOKEN.lastIndex = pos;
  const m = TOKEN.exec(ctx.texto);
  if (!m) return null;
  let fin = pos + m[0].length;
  const norm = ctx.tn.slice(pos, fin);
  // «N.», «Nro.»: el punto es de la abreviatura.
  if (ABREVIATURAS_NUMERO.has(norm) && ctx.tn[fin] === ".") fin++;
  return { inicio: pos, fin, norm, mayus: ES_MAYUS.test(ctx.texto[pos]) };
}

/** Espacios (y, si se pide, un guion con espacios) tras `pos`: devuelve dónde empieza lo siguiente. */
function hueco(ctx: Contexto, pos: number, conGuion: boolean): { pos: number; guion: boolean } | null {
  const re = conGuion ? HUECO_CON_GUION : HUECO;
  re.lastIndex = pos;
  const m = re.exec(ctx.texto);
  if (!m) return null;
  return { pos: pos + m[0].length, guion: /[-–—]/.test(m[0]) };
}

interface OpcionesNombre {
  max: number;
  /** Admite palabras numéricas («Unidad Educativa 12 de Octubre»). */
  numeros?: boolean;
  /** Términos que normalmente se excluyen pero aquí forman parte del nombre («Banco Unión»). */
  permitidas?: ReadonlySet<string>;
}

function palabraValida(t: Token, op: OpcionesNombre): boolean {
  if (op.numeros && NUMERO_SUELTO.test(t.norm)) return true;
  if (!t.mayus || t.norm.length < 2) return false;
  if (EXCLUIDOS.has(t.norm) && !op.permitidas?.has(t.norm)) return false;
  return true;
}

/** Lee de 1 a `max` palabras de nombre propio (con conectores intermedios) desde `pos`. */
function leerNombrePropio(
  ctx: Contexto,
  pos: number,
  op: OpcionesNombre,
): { fin: number; palabras: number; tokens: string[] } | null {
  let fin = -1;
  let palabras = 0;
  const tokens: string[] = [];
  let p = pos;
  while (palabras < op.max) {
    let t = leerToken(ctx, p);
    if (!t) break;
    // Artículo inicial con mayúscula («El Alto», «La Paz»): forma parte del nombre.
    if (palabras === 0 && t.mayus && ARTICULOS.has(t.norm)) {
      const h = hueco(ctx, t.fin, false);
      const t2 = h ? leerToken(ctx, h.pos) : null;
      if (!t2 || !palabraValida(t2, op)) break;
      tokens.push(t.norm);
      t = t2;
    }
    if (!palabraValida(t, op)) break;
    tokens.push(t.norm);
    fin = t.fin;
    palabras++;
    // Siguiente: otra palabra, o un conector («de», «de la») seguido de otra palabra.
    const h = hueco(ctx, fin, false);
    if (!h) break;
    let q = h.pos;
    for (let k = 0; k < 2; k++) {
      const c = leerToken(ctx, q);
      if (!c || c.mayus || !CONECTORES_NOMBRE.has(c.norm)) break;
      const hc = hueco(ctx, c.fin, false);
      if (!hc) break;
      q = hc.pos;
    }
    const sig = leerToken(ctx, q);
    if (!sig || !palabraValida(sig, op)) break;
    p = q;
  }
  return palabras > 0 ? { fin, palabras, tokens } : null;
}

const esMayus = (ctx: Contexto, i: number): boolean => ES_MAYUS.test(ctx.texto[i] ?? "");

/* ------------------------------------------------------------------ */
/* FECHA                                                               */
/* ------------------------------------------------------------------ */

const MESES =
  "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre";
const MES_NUMERO: Record<string, number> = {
  enero: 1, febrero: 2, marzo: 3, abril: 4, mayo: 5, junio: 6, julio: 7, agosto: 8,
  septiembre: 9, setiembre: 9, octubre: 10, noviembre: 11, diciembre: 12,
};

const DIAS_POR_MES = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function esBisiesto(anio: number): boolean {
  return (anio % 4 === 0 && anio % 100 !== 0) || anio % 400 === 0;
}

/** Día válido según el mes (y año bisiesto): «31/04/2021» y «29/02/2021» no son fechas. */
function fechaValida(dia: number, mes: number, anio: number): boolean {
  if (!(mes >= 1 && mes <= 12 && anio >= 1900 && anio <= 2100 && dia >= 1)) return false;
  const maximo = mes === 2 && esBisiesto(anio) ? 29 : DIAS_POR_MES[mes - 1];
  return dia <= maximo;
}

/** Fechas completas con año de 4 cifras: «12 de marzo de 2021», «12/03/2021», «12-03-2021», «12.03.2021», «2021-03-12». */
export function detectarFechas(ctx: Contexto): Candidato[] {
  const re = new RegExp(
    `${IZQ}(?:` +
      `(?<d1>\\d{1,2})[°º]?[ \\t]{1,5}de[ \\t]{1,5}(?<mes>${MESES})[ \\t]{1,5}(?:de|del)[ \\t]{1,5}(?:ano[ \\t]{1,5})?(?<a1>\\d{4})` +
      `|(?<d2>\\d{1,2})[ \\t]{0,3}[/.-][ \\t]{0,3}(?<m2>\\d{1,2})[ \\t]{0,3}[/.-][ \\t]{0,3}(?<a2>\\d{4})` +
      `|(?<a3>\\d{4})-(?<m3>\\d{2})-(?<d3>\\d{2})` +
      `)${DER}`,
    "gu",
  );
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    const g = m.groups ?? {};
    let ok: boolean;
    if (g.mes) ok = fechaValida(Number(g.d1), MES_NUMERO[g.mes], Number(g.a1));
    else if (g.a2) ok = fechaValida(Number(g.d2), Number(g.m2), Number(g.a2));
    else ok = fechaValida(Number(g.d3), Number(g.m3), Number(g.a3));
    if (!ok) continue;
    salida.push(candidato(m.index, m.index + m[0].length, "FECHA", P.fecha));
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* MONTO                                                               */
/* ------------------------------------------------------------------ */

const CIFRA = "\\d{1,12}(?:[.,]\\d{3}){0,4}(?:[.,]\\d{1,2})?";

/** «Bs 1.500», «Bs. 1500,50», «1.500 bolivianos», «$us 200», «200 dólares» y «(Un mil quinientos 00/100 bolivianos)». */
export function detectarMontos(ctx: Contexto): Candidato[] {
  const patrones = [
    `${IZQ}(?:bs\\.?|\\$us\\.?|us\\$|usd|\\$)[ \\t]{0,3}${CIFRA}(?:[.,]-{1,2})?${DER}`,
    `${IZQ}${CIFRA}[ \\t]{1,3}(?:bolivianos?|bs\\.?|dolares(?:[ \\t]{1,3}(?:americanos|estadounidenses))?|\\$us|usd)${DER}`,
    // En letras: el paréntesis debe nombrar una moneda («(Un mil 00/100 bolivianos)»); «(causa 12/100)» no es monto.
    `\\((?=[^()\\n]{0,140}(?:bolivianos?|dolares|\\bbs\\b|\\$us|\\busd\\b))[^()\\n]{0,100}\\d{2}/100[^()\\n]{0,20}\\)`,
  ];
  const salida: Candidato[] = [];
  for (const patron of patrones) {
    for (const m of ctx.tn.matchAll(new RegExp(patron, "gu"))) {
      salida.push(candidato(m.index, m.index + m[0].length, "MONTO", P.monto));
    }
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* JUZGADO                                                             */
/* ------------------------------------------------------------------ */

/**
 * Lee la denominación que sigue a «Juzgado», «Sala», «Tribunal» o «Fiscalía»: descriptores («Público de Familia»),
 * número u ordinal («3°», «Nº 2», «Tercero») y la ciudad que la acompaña («de El Alto», «- La Paz»).
 * Solo se considera dato si trae número o ciudad: «Tribunal Supremo de Justicia» queda visible.
 */
function leerDenominacion(
  ctx: Contexto,
  desde: number,
): { fin: number; numero: boolean; lugar: boolean; supremo: boolean } | null {
  let fin = desde;
  let pos = desde;
  let numero = false;
  let lugar = false;
  let supremo = false;
  for (let vuelta = 0; vuelta < 16; vuelta++) {
    const h = hueco(ctx, pos, true);
    if (!h) break;
    // Tras un guion solo puede venir la ciudad: «DE TURNO - LA PAZ».
    if (h.guion) {
      const l = leerNombrePropio(ctx, h.pos, { max: 4 });
      if (l) {
        fin = l.fin;
        lugar = true;
      }
      break;
    }
    // Conectores («de», «de la»); «La Paz» y «El Alto» con mayúscula empiezan la ciudad.
    let q = h.pos;
    let conectores = 0;
    for (let k = 0; k < 3; k++) {
      const c = leerToken(ctx, q);
      if (!c || !CONECTORES_DENOMINACION.has(c.norm)) break;
      if (c.mayus && ARTICULOS.has(c.norm)) break;
      const hc = hueco(ctx, c.fin, false);
      if (!hc) break;
      conectores++;
      q = hc.pos;
    }
    const x = leerToken(ctx, q);
    if (!x) break;
    if (DESCRIPTORES_JUZGADO.has(x.norm)) {
      if (x.norm === "supremo" || x.norm === "plurinacional" || x.norm === "constitucional") supremo = true;
      fin = x.fin;
      pos = x.fin;
      continue;
    }
    if (ORDINALES.has(x.norm) || NUMERO.test(x.norm)) {
      numero = true;
      fin = x.fin;
      pos = x.fin;
      continue;
    }
    if (MARCADOR_NUMERO.test(x.norm)) {
      const h2 = hueco(ctx, x.fin, false);
      const t2 = h2 ? leerToken(ctx, h2.pos) : null;
      if (t2 && NUMERO.test(t2.norm)) {
        numero = true;
        fin = t2.fin;
        pos = t2.fin;
        continue;
      }
      break;
    }
    // «Juzgado La Paz» (sin «de»): el artículo con mayúscula también abre el nombre de la ciudad.
    if ((conectores > 0 || ARTICULOS.has(x.norm)) && x.mayus) {
      const l = leerNombrePropio(ctx, q, { max: 4 });
      if (l) {
        fin = l.fin;
        lugar = true;
      }
    }
    break;
  }
  if (fin === desde) return { fin, numero: false, lugar: false, supremo };
  return { fin, numero, lugar, supremo };
}

export function detectarJuzgados(ctx: Contexto): Candidato[] {
  const re = new RegExp(`${IZQ}(?:juzgado|sala|tribunal|fiscalia)${DER}`, "gu");
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(re)) {
    if (!esMayus(ctx, m.index)) continue;
    const r = leerDenominacion(ctx, m.index + m[0].length);
    if (!r || r.supremo || !(r.numero || r.lugar)) continue;
    salida.push(candidato(m.index, r.fin, "JUZGADO", P.juzgado));
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* INSTITUCION                                                         */
/* ------------------------------------------------------------------ */

const OPCIONES_INSTITUCION: OpcionesNombre = {
  max: 6,
  numeros: true,
  permitidas: new Set(["union", ...PALABRAS_DEBILES_INSTITUCION]),
};

/** El nombre necesita al menos una palabra «propia» (no solo «Municipal», «Nacional»...). */
function tieneNombrePropio(tokens: string[]): boolean {
  return tokens.some(
    (t) => !CONECTORES_NOMBRE.has(t) && !PALABRAS_DEBILES_INSTITUCION.has(t) && !NUMERO_SUELTO.test(t),
  );
}

const SUFIJO_EMPRESA =
  /(?<![\p{L}\p{N}])(?:S\.[ \t]?R\.[ \t]?L\.?|SRL|S\.[ \t]?A\.[ \t]?S\.?|SAS|S\.[ \t]?A\.?|SA|LTDA\.?|Ltda\.?)(?![\p{L}\p{N}])/gu;

const COMILLA_INICIAL = /^["'“”«‘]/;

/** Inicio del nombre de una empresa que termina justo antes de su sufijo societario, o -1 si no hay nombre. */
function inicioDeEmpresa(ctx: Contexto, sufijo: number): number {
  let inicioLinea = sufijo;
  const limite = Math.max(0, sufijo - 120);
  while (inicioLinea > limite && ctx.texto[inicioLinea - 1] !== "\n") inicioLinea--;
  // Si la ventana corta una palabra a la mitad, se empieza en el primer espacio de la ventana.
  if (inicioLinea > 0 && ctx.texto[inicioLinea - 1] !== "\n") {
    while (inicioLinea < sufijo && !/\s/u.test(ctx.texto[inicioLinea])) inicioLinea++;
  }
  const tokens = [...ctx.texto.slice(inicioLinea, sufijo).matchAll(/\S+/gu)];
  let inicio = -1;
  let palabras = 0;
  for (let i = tokens.length - 1; i >= 0 && palabras < 6; i--) {
    const t = tokens[i];
    // «"Flota Andina S.R.L."»: la comilla no es parte del nombre y marca dónde empieza.
    const abreComilla = COMILLA_INICIAL.test(t[0]);
    const palabra = abreComilla ? t[0].slice(1) : t[0];
    const inicioPalabra = inicioLinea + t.index + (abreComilla ? 1 : 0);
    // Una coma pegada a la palabra anterior al sufijo es admisible («Agro Sur, S.R.L.»); cualquier otro signo corta.
    if (/[,;:.]$/.test(palabra) && !(i === tokens.length - 1 && palabra.endsWith(","))) break;
    const limpia = palabra.replace(/[^\p{L}\p{N}&]/gu, "");
    const norm = ctx.tn.slice(inicioPalabra, inicioPalabra + limpia.length);
    if (CONECTORES_EMPRESA.has(norm)) continue;
    if (!ES_MAYUS.test(palabra[0] ?? "") || limpia.length < 2) break;
    if (EXCLUIDOS.has(norm) && !PALABRAS_DEBILES_INSTITUCION.has(norm) && norm !== "union") break;
    inicio = inicioPalabra;
    palabras++;
    if (abreComilla) break;
  }
  return inicio;
}

const CLAVES_INSTITUCION = new RegExp(
  `${IZQ}(?:unidad[ \\t]{1,5}educativa|colegio|hospital|clinica|banco)${DER}`,
  "gu",
);
const CLAVE_EMPLEADOR = new RegExp(
  `${IZQ}trabaj\\w{1,6}[ \\t]{1,5}(?:en|para)[ \\t]{1,5}(?:(?:la|el|lo)[ \\t]{1,5})?` +
    `(?:(?:empresa|firma|institucion|compania|entidad|cooperativa|fabrica|tienda)[ \\t]{1,5}(?:de[ \\t]{1,5})?)?`,
  "gu",
);

export function detectarInstituciones(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  // 1) «Unidad Educativa …», «Colegio …», «Hospital …», «Clínica …», «Banco …».
  for (const m of ctx.tn.matchAll(CLAVES_INSTITUCION)) {
    if (!esMayus(ctx, m.index)) continue;
    const h = hueco(ctx, m.index + m[0].length, false);
    if (!h) continue;
    // «Unidad Educativa "Simón Bolívar"»: se salta la comilla de apertura.
    let pos = COMILLA_INICIAL.test(ctx.texto[h.pos] ?? "") ? h.pos + 1 : h.pos;
    // «Hospital de Clínicas»: conector antes del nombre.
    const c = leerToken(ctx, pos);
    if (c && !c.mayus && CONECTORES_NOMBRE.has(c.norm)) {
      const hc = hueco(ctx, c.fin, false);
      if (!hc) continue;
      pos = hc.pos;
    }
    const nombre = leerNombrePropio(ctx, pos, OPCIONES_INSTITUCION);
    if (!nombre || !tieneNombrePropio(nombre.tokens)) continue;
    // «Banco Central de Bolivia» es una referencia genérica.
    if (nombre.tokens[0] === "central") continue;
    salida.push(candidato(m.index, nombre.fin, "INSTITUCION", P.institucion));
  }
  // 2) Empleador tras «trabaja en».
  for (const m of ctx.tn.matchAll(CLAVE_EMPLEADOR)) {
    const inicio = m.index + m[0].length;
    const nombre = leerNombrePropio(ctx, inicio, { max: 5 });
    if (!nombre) continue;
    const norm = ctx.tn.slice(inicio, nombre.fin).replace(/\s+/g, " ");
    if (SEDES_VISIBLES.has(norm) || TOPONIMOS.includes(norm)) continue;
    salida.push(candidato(inicio, nombre.fin, "INSTITUCION", P.institucion));
  }
  // 3) Empresas con sufijo societario (S.R.L., S.A., Ltda.).
  for (const m of ctx.texto.matchAll(SUFIJO_EMPRESA)) {
    const inicio = inicioDeEmpresa(ctx, m.index);
    if (inicio < 0) continue;
    salida.push(candidato(inicio, m.index + m[0].length, "INSTITUCION", P.institucion));
  }
  return salida;
}

/* ------------------------------------------------------------------ */
/* LUGAR                                                               */
/* ------------------------------------------------------------------ */

const RE_LUGARES = new RegExp(
  `${IZQ}(?:${[...LUGARES]
    .sort((a, b) => b.length - a.length)
    .map((l) => escaparRegExp(l).replace(/ /g, ESP))
    .join("|")})${DER}`,
  "gu",
);
const RE_DISPARADOR_LUGAR = new RegExp(`${IZQ}(?:villa|urbanizacion|comunidad|provincia)${DER}`, "gu");

/**
 * Lugares que no son la ciudad sede: lista de barrios, municipios y provincias (con inicial mayúscula) y los
 * disparadores «Villa X», «Urbanización X», «comunidad X» y «provincia X». Las capitales de departamento y
 * «Bolivia» se mantienen. «zona X» ya lo cubre la detección de direcciones.
 */
export function detectarLugares(ctx: Contexto): Candidato[] {
  const salida: Candidato[] = [];
  for (const m of ctx.tn.matchAll(RE_LUGARES)) {
    if (!esMayus(ctx, m.index)) continue;
    const norm = m[0].replace(/\s+/g, " ");
    if (SEDES_VISIBLES.has(norm)) continue;
    salida.push(candidato(m.index, m.index + m[0].length, "LUGAR", P.lugar));
  }
  for (const m of ctx.tn.matchAll(RE_DISPARADOR_LUGAR)) {
    let pos = m.index + m[0].length;
    const h = hueco(ctx, pos, false);
    if (!h) continue;
    pos = h.pos;
    // «provincia de Ingavi», «comunidad de Achica Arriba».
    const c = leerToken(ctx, pos);
    if (c && !c.mayus && (c.norm === "de" || c.norm === "del")) {
      const h2 = hueco(ctx, c.fin, false);
      if (!h2) continue;
      pos = h2.pos;
    }
    const nombre = leerNombrePropio(ctx, pos, { max: 3, numeros: m[0] === "villa" });
    if (!nombre) continue;
    const norm = ctx.tn.slice(pos, nombre.fin).replace(/\s+/g, " ");
    if (SEDES_VISIBLES.has(norm)) continue;
    salida.push(candidato(m.index, nombre.fin, "LUGAR", P.lugar));
  }
  return salida;
}
