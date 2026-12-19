import { deflateRawSync } from "node:zlib";
import { esEscritoJudicial } from "../ia/redaccion-tipos";

/**
 * Exportación a Word sin dependencias: un ZIP armado a mano (`zlib.deflateRawSync`, CRC32 propio y directorio
 * central) con las tres partes mínimas de un DOCX: `[Content_Types].xml`, `_rels/.rels` y `word/document.xml`.
 * Un párrafo por línea; las líneas `# ` y `## ` salen en negrita (título y secciones).
 */

/** Máximo de caracteres que se exportan (el servicio responde 413 si se supera; nunca se trunca en silencio). */
export const MAX_CARACTERES_DOCX = 300_000;

export const MIME_DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const TABLA_CRC = (() => {
  const tabla = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tabla[n] = c >>> 0;
  }
  return tabla;
})();

export function crc32(datos: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < datos.length; i++) c = TABLA_CRC[(c ^ datos[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Caracteres que XML 1.0 no admite (controles salvo tabulador, salto de línea y retorno; U+FFFE y U+FFFF) y
 * sustitutos sueltos. Se eliminan, y el tabulador pasa a espacio.
 */
function limpiarXml(texto: string): string {
  return texto
    .replace(/\t/g, " ")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F￾￿]/g, "")
    .replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "");
}

export function escaparXml(texto: string): string {
  return limpiarXml(texto)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function parrafo(linea: string): string {
  let texto = linea;
  let negrita = false;
  if (texto.startsWith("## ")) {
    texto = texto.slice(3);
    negrita = true;
  } else if (texto.startsWith("# ")) {
    texto = texto.slice(2);
    negrita = true;
  }
  if (texto.trim() === "" && !negrita) return "<w:p/>";
  const propiedades = negrita ? "<w:rPr><w:b/></w:rPr>" : "";
  return `<w:p><w:r>${propiedades}<w:t xml:space="preserve">${escaparXml(texto)}</w:t></w:r></w:p>`;
}

export function documentoXml(texto: string): string {
  const lineas = texto.split(/\r\n|\r|\n/);
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    lineas.map(parrafo).join("") +
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>' +
    "</w:body></w:document>"
  );
}

const CONTENT_TYPES =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  "</Types>";

const RELS =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
  "</Relationships>";

interface Parte {
  nombre: string;
  datos: Buffer;
}

/** ZIP mínimo (método 8, deflate). Fecha y hora fijas: la salida es determinista. */
export function construirZip(partes: Parte[]): Buffer {
  const DOS_HORA = 0;
  const DOS_FECHA = (0 << 9) | (1 << 5) | 1; // 1980-01-01
  const locales: Buffer[] = [];
  const centrales: Buffer[] = [];
  let desplazamiento = 0;
  for (const p of partes) {
    const nombre = Buffer.from(p.nombre, "utf8");
    const comprimido = deflateRawSync(p.datos);
    const crc = crc32(p.datos);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // nombres en UTF-8
    local.writeUInt16LE(8, 8);
    local.writeUInt16LE(DOS_HORA, 10);
    local.writeUInt16LE(DOS_FECHA, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(comprimido.length, 18);
    local.writeUInt32LE(p.datos.length, 22);
    local.writeUInt16LE(nombre.length, 26);
    local.writeUInt16LE(0, 28);
    locales.push(local, nombre, comprimido);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(8, 10);
    central.writeUInt16LE(DOS_HORA, 12);
    central.writeUInt16LE(DOS_FECHA, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(comprimido.length, 20);
    central.writeUInt32LE(p.datos.length, 24);
    central.writeUInt16LE(nombre.length, 28);
    central.writeUInt32LE(desplazamiento, 42);
    centrales.push(central, nombre);

    desplazamiento += local.length + nombre.length + comprimido.length;
  }
  const directorio = Buffer.concat(centrales);
  const fin = Buffer.alloc(22);
  fin.writeUInt32LE(0x06054b50, 0);
  fin.writeUInt16LE(partes.length, 8);
  fin.writeUInt16LE(partes.length, 10);
  fin.writeUInt32LE(directorio.length, 12);
  fin.writeUInt32LE(desplazamiento, 16);
  return Buffer.concat([...locales, directorio, fin]);
}

/** Documento Word con el texto dado (un párrafo por línea). */
export function construirDocx(texto: string): Buffer {
  return construirZip([
    { nombre: "[Content_Types].xml", datos: Buffer.from(CONTENT_TYPES, "utf8") },
    { nombre: "_rels/.rels", datos: Buffer.from(RELS, "utf8") },
    { nombre: "word/document.xml", datos: Buffer.from(documentoXml(texto), "utf8") },
  ]);
}

/* ---------------------------------------------------------------------------------------------------------------
 * Formato forense (Fase 9): el escrito con la estructura que piden los juzgados de Bolivia. Sin dependencias.
 * ------------------------------------------------------------------------------------------------------------- */

/**
 * Parámetros del formato forense, en un solo lugar para ajustarlos (A VALIDAR por un abogado de familia). Medidas en
 * veinteavos de punto (twips): 1 cm = 567. Carta; márgenes izquierdo y superior 3 cm, derecho e inferior 2,5 cm; Times
 * New Roman 12 pt; interlineado 1,5; texto justificado.
 */
export const FORMATO_FORENSE = {
  papel: { ancho: 12240, alto: 15840 },
  margenes: { izquierdo: 1701, superior: 1701, derecho: 1417, inferior: 1417 },
  fuente: "Times New Roman",
  /** Medios puntos (24 = 12 pt). */
  tamano: 24,
  /** Interlineado en 240avos de línea (360 = 1,5). */
  interlineado: 360,
  /** Sangría izquierda de la suma, para que quede en la mitad derecha de la página. */
  sangriaSuma: 4536,
} as const;

export interface DatosForenses {
  tipoEscrito: string;
  /** `casos.juzgado`; null si no consta (sale el marcador «[JUZGADO]»). */
  juzgado: string | null;
  nurej: string | null;
  /** Nombre del abogado que firma. */
  abogado: string | null;
  /** Fecha del escrito, `YYYY-MM-DD` (hora de Bolivia). */
  fecha: string;
  /** Opcionales que propuso el Redactor (se ignoran si el texto editado ya trae su propia línea). */
  suma?: string | null;
  destinatario?: string | null;
  otrosies?: string[] | null;
}

interface Corrida {
  t: string;
  b?: boolean;
}

type Alineacion = "left" | "right" | "center" | "both";

const ORDINALES = ["PRIMER", "SEGUNDO", "TERCER", "CUARTO", "QUINTO", "SEXTO", "SÉPTIMO", "OCTAVO", "NOVENO", "DÉCIMO"];
const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
];

function fechaLarga(fecha: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!m) return fecha;
  return `${Number(m[3])} de ${MESES[Number(m[2]) - 1] ?? m[2]} de ${m[1]}`;
}

function parrafoForense(corridas: Corrida[], alineacion: Alineacion, sangriaIzquierda = 0): string {
  const ppr = `<w:pPr><w:jc w:val="${alineacion}"/>${sangriaIzquierda > 0 ? `<w:ind w:left="${sangriaIzquierda}"/>` : ""}</w:pPr>`;
  const runs = corridas
    .map((c) => `<w:r>${c.b ? "<w:rPr><w:b/></w:rPr>" : ""}<w:t xml:space="preserve">${escaparXml(c.t)}</w:t></w:r>`)
    .join("");
  return `<w:p>${ppr}${runs}</w:p>`;
}

const parrafoVacio = (): string => "<w:p/>";

interface EscritoAnalizado {
  titulo: string | null;
  suma: string | null;
  destinatario: string | null;
  otrosies: string[];
  cuerpo: { encabezado: boolean; texto: string }[];
  petitorio: string[];
}

const RE_SUMA = /^suma\s*:\s*(.*)$/i;
const RE_JUEZ = /^se[ñn]or(?:a)?\s+juez/i;
const RE_OTROSI = /^otros[íi]\s*(?:\d{1,2}|[ivx]{1,4})?\s*[.:\-–]*\s*(.*)$/i;
const RE_POR_TANTO = /^por\s+tanto\s*:?\s*$/i;

/**
 * Separa el texto del escrito (el mismo del editor: `# Título`, `## Sección` y el contenido debajo) en las partes del
 * formato forense. Las líneas `SUMA:`, `SEÑOR JUEZ...` y `OTROSÍ...` se reconocen por su prefijo (también si las puso
 * el abogado al editar); `## Petitorio` y `POR TANTO:` abren el petitorio.
 */
export function analizarEscrito(texto: string): EscritoAnalizado {
  const salida: EscritoAnalizado = { titulo: null, suma: null, destinatario: null, otrosies: [], cuerpo: [], petitorio: [] };
  let enPetitorio = false;
  for (const bruta of texto.split(/\r\n|\r|\n/)) {
    const linea = bruta.trim();
    if (linea === "") continue;
    let m: RegExpExecArray | null;
    if ((m = RE_SUMA.exec(linea))) {
      if (m[1].trim()) salida.suma = m[1].trim();
    } else if (RE_JUEZ.test(linea)) {
      salida.destinatario = linea;
    } else if ((m = RE_OTROSI.exec(linea))) {
      if (m[1].trim()) salida.otrosies.push(m[1].trim());
    } else if (RE_POR_TANTO.test(linea) || /^##\s+(petitorio|por tanto)\s*:?\s*$/i.test(linea)) {
      enPetitorio = true;
    } else if (linea.startsWith("## ")) {
      enPetitorio = false;
      salida.cuerpo.push({ encabezado: true, texto: linea.slice(3).trim() });
    } else if (linea.startsWith("# ")) {
      if (salida.titulo === null) salida.titulo = linea.slice(2).trim();
    } else if (enPetitorio) {
      salida.petitorio.push(linea.replace(/^(?:[-•*]|\d{1,2}[.)-])\s+/, ""));
    } else {
      salida.cuerpo.push({ encabezado: false, texto: linea });
    }
  }
  return salida;
}

/** «SEÑOR JUEZ PÚBLICO DE FAMILIA ...» a partir de `casos.juzgado` (o el marcador «[JUZGADO]»). */
export function destinatarioForense(juzgado: string | null): string {
  const base = "SEÑOR JUEZ PÚBLICO DE FAMILIA";
  const j = juzgado?.replace(/\s+/g, " ").trim();
  if (!j) return `${base} [JUZGADO]`;
  const resto = j.replace(/^juzgado\s+p[úu]blico\s+de\s+familia\s*/i, "");
  return resto !== j ? `${base} ${resto.toUpperCase()}`.trim() : `${base} (${j.toUpperCase()})`;
}

const STYLES_FORENSE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
  "<w:docDefaults><w:rPrDefault><w:rPr>" +
  `<w:rFonts w:ascii="${FORMATO_FORENSE.fuente}" w:hAnsi="${FORMATO_FORENSE.fuente}" w:cs="${FORMATO_FORENSE.fuente}" w:eastAsia="${FORMATO_FORENSE.fuente}"/>` +
  `<w:sz w:val="${FORMATO_FORENSE.tamano}"/><w:szCs w:val="${FORMATO_FORENSE.tamano}"/><w:lang w:val="es-BO"/>` +
  "</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>" +
  `<w:spacing w:after="0" w:line="${FORMATO_FORENSE.interlineado}" w:lineRule="auto"/><w:jc w:val="both"/>` +
  "</w:pPr></w:pPrDefault></w:docDefaults>" +
  '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
  "</w:styles>";

const CONTENT_TYPES_FORENSE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
  '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
  "</Types>";

const RELS_DOCUMENTO_FORENSE =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
  '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
  "</Relationships>";

/**
 * Word con el formato forense: suma (negrita, a la derecha, «SOLICITA ...»), destinatario, NUREJ, cuerpo justificado,
 * «POR TANTO:» con el petitorio, otrosíes numerados, lugar y fecha y firma con matrícula. Los datos que faltan salen
 * como marcadores entre corchetes para que el abogado los complete. Es un BORRADOR: no se presenta sin revisión.
 */
export function construirDocxForense(escrito: string, datos: DatosForenses): Buffer {
  const a = analizarEscrito(escrito);
  // Dictamen, informe para el cliente, conciliación y estrategia probatoria no van dirigidos al juez: sin encabezado judicial.
  if (!esEscritoJudicial(datos.tipoEscrito)) return construirDocxInterno(a, datos);
  const partes: string[] = [];

  const suma = (a.suma || datos.suma?.trim() || (a.titulo ? `SOLICITA ${a.titulo}` : "SOLICITA [SUMA]")).toUpperCase();
  partes.push(parrafoForense([{ t: suma, b: true }], "right", FORMATO_FORENSE.sangriaSuma));
  partes.push(parrafoVacio());

  const destinatario = a.destinatario || datos.destinatario?.trim() || destinatarioForense(datos.juzgado);
  partes.push(parrafoForense([{ t: destinatario.toUpperCase(), b: true }], "left"));
  if (datos.tipoEscrito !== "demanda" || datos.nurej) {
    partes.push(parrafoForense([{ t: "NUREJ: ", b: true }, { t: datos.nurej?.trim() || "[NUREJ]" }], "left"));
  }
  partes.push(parrafoVacio());

  for (const c of a.cuerpo) {
    partes.push(c.encabezado ? parrafoForense([{ t: c.texto, b: true }], "left") : parrafoForense([{ t: c.texto }], "both"));
  }
  partes.push(parrafoVacio());

  partes.push(parrafoForense([{ t: "POR TANTO:", b: true }], "left"));
  if (a.petitorio.length === 0) partes.push(parrafoForense([{ t: "[Completar el petitorio]" }], "both"));
  a.petitorio.forEach((p, i) => partes.push(parrafoForense([{ t: `${i + 1}.- ${p}` }], "both")));
  partes.push(parrafoVacio());

  const otrosies = a.otrosies.length > 0 ? a.otrosies : (datos.otrosies ?? []).map((o) => o.trim()).filter((o) => o);
  otrosies.forEach((o, i) => {
    const etiqueta = i < ORDINALES.length ? `${ORDINALES[i]} OTROSÍ.- ` : `OTROSÍ ${i + 1}.- `;
    partes.push(parrafoForense([{ t: etiqueta, b: true }, { t: o }], "both"));
  });
  if (otrosies.length > 0) partes.push(parrafoVacio());

  partes.push(parrafoForense([{ t: `[CIUDAD], ${fechaLarga(datos.fecha)}` }], "left"));
  partes.push(parrafoVacio(), parrafoVacio());
  partes.push(parrafoForense([{ t: "______________________________" }], "center"));
  partes.push(parrafoForense([{ t: datos.abogado?.trim() || "[ABOGADO]", b: true }], "center"));
  partes.push(parrafoForense([{ t: "Abogado" }], "center"));
  partes.push(parrafoForense([{ t: "Matrícula: ________" }], "center"));
  return empaquetarForense(partes);
}

/** Encabezado del petitorio de cada documento de trabajo. */
const ENCABEZADO_PETITORIO_INTERNO: Record<string, string> = {
  dictamen: "Recomendaciones",
  informe_cliente: "Pasos siguientes",
  conciliacion: "Puntos del acuerdo propuesto",
  estrategia_probatoria: "Lista de comprobación",
};

const TITULO_INTERNO: Record<string, string> = {
  dictamen: "DICTAMEN JURÍDICO",
  informe_cliente: "INFORME DE VIABILIDAD",
  conciliacion: "PROPUESTA DE CONCILIACIÓN",
  estrategia_probatoria: "ESTRATEGIA PROBATORIA",
};

/**
 * Word de un documento de trabajo (dictamen, informe para el cliente, propuesta de conciliación, estrategia probatoria):
 * mismo estilo (fuente, márgenes, interlineado) pero SIN suma, destinatario judicial, NUREJ, «por tanto» ni otrosíes.
 * Lleva título, aviso de borrador, cuerpo, la lista final, lugar y fecha y firma. Es un BORRADOR para el abogado.
 */
function construirDocxInterno(a: EscritoAnalizado, datos: DatosForenses): Buffer {
  const partes: string[] = [];
  const titulo = TITULO_INTERNO[datos.tipoEscrito] ?? (a.titulo ?? "DOCUMENTO").toUpperCase();
  partes.push(parrafoForense([{ t: titulo, b: true }], "center"));
  if (a.titulo && TITULO_INTERNO[datos.tipoEscrito]) partes.push(parrafoForense([{ t: a.titulo, b: true }], "center"));
  partes.push(parrafoForense([{ t: "Documento de trabajo: borrador para revisión del abogado." }], "center"));
  partes.push(parrafoVacio());
  for (const c of a.cuerpo) {
    partes.push(c.encabezado ? parrafoForense([{ t: c.texto, b: true }], "left") : parrafoForense([{ t: c.texto }], "both"));
  }
  if (a.petitorio.length > 0) {
    partes.push(parrafoVacio());
    partes.push(parrafoForense([{ t: ENCABEZADO_PETITORIO_INTERNO[datos.tipoEscrito] ?? "Puntos finales", b: true }], "left"));
    a.petitorio.forEach((p, i) => partes.push(parrafoForense([{ t: `${i + 1}.- ${p}` }], "both")));
  }
  partes.push(parrafoVacio());
  partes.push(parrafoForense([{ t: `[CIUDAD], ${fechaLarga(datos.fecha)}` }], "left"));
  partes.push(parrafoVacio(), parrafoVacio());
  partes.push(parrafoForense([{ t: "______________________________" }], "center"));
  partes.push(parrafoForense([{ t: datos.abogado?.trim() || "[ABOGADO]", b: true }], "center"));
  partes.push(parrafoForense([{ t: "Abogado" }], "center"));
  return empaquetarForense(partes);
}

/** Arma el .docx con el estilo forense a partir de los párrafos ya construidos. */
function empaquetarForense(partes: string[]): Buffer {
  const m = FORMATO_FORENSE.margenes;
  const documento =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    partes.join("") +
    `<w:sectPr><w:pgSz w:w="${FORMATO_FORENSE.papel.ancho}" w:h="${FORMATO_FORENSE.papel.alto}"/>` +
    `<w:pgMar w:top="${m.superior}" w:right="${m.derecho}" w:bottom="${m.inferior}" w:left="${m.izquierdo}" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr>` +
    "</w:body></w:document>";
  return construirZip([
    { nombre: "[Content_Types].xml", datos: Buffer.from(CONTENT_TYPES_FORENSE, "utf8") },
    { nombre: "_rels/.rels", datos: Buffer.from(RELS, "utf8") },
    { nombre: "word/document.xml", datos: Buffer.from(documento, "utf8") },
    { nombre: "word/styles.xml", datos: Buffer.from(STYLES_FORENSE, "utf8") },
    { nombre: "word/_rels/document.xml.rels", datos: Buffer.from(RELS_DOCUMENTO_FORENSE, "utf8") },
  ]);
}
