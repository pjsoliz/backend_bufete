import { deflateRawSync } from "node:zlib";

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
