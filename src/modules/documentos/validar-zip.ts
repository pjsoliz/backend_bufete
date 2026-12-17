const FIRMA_FIN_DIRECTORIO = 0x06054b50;
const FIRMA_ENTRADA_CENTRAL = 0x02014b50;
const MAX_COMENTARIO = 0xffff;
const MAX_ENTRADAS = 5000;

export const MAX_DESCOMPRIMIDO_BYTES = 50 * 1024 * 1024;
export const MAX_PROPORCION = 100;

/**
 * Lee el directorio central de un ZIP (sin descomprimir nada) y devuelve un mensaje de error
 * si el DOCX es sospechoso, o `null` si es aceptable.
 */
export function validarDocxZip(buffer: Buffer): string | null {
  const invalido = "El archivo DOCX no es válido";

  // Registro de fin del directorio central: en los últimos 22 + 65535 bytes.
  const minimo = Math.max(0, buffer.length - (22 + MAX_COMENTARIO));
  let fin = -1;
  for (let i = buffer.length - 22; i >= minimo; i--) {
    if (buffer.readUInt32LE(i) === FIRMA_FIN_DIRECTORIO) {
      fin = i;
      break;
    }
  }
  if (fin < 0) return invalido;

  const totalEntradas = buffer.readUInt16LE(fin + 10);
  const tamanoDirectorio = buffer.readUInt32LE(fin + 12);
  const inicioDirectorio = buffer.readUInt32LE(fin + 16);
  if (
    totalEntradas === 0xffff ||
    tamanoDirectorio === 0xffffffff ||
    inicioDirectorio === 0xffffffff
  ) {
    return "El archivo DOCX usa un formato ZIP no admitido";
  }
  if (totalEntradas > MAX_ENTRADAS) return "El archivo DOCX tiene demasiadas partes";
  if (inicioDirectorio + tamanoDirectorio > fin) return invalido;

  let pos = inicioDirectorio;
  let total = 0;
  let tieneTipos = false;
  let tieneDocumento = false;
  for (let n = 0; n < totalEntradas; n++) {
    if (pos + 46 > buffer.length || buffer.readUInt32LE(pos) !== FIRMA_ENTRADA_CENTRAL) {
      return invalido;
    }
    const descomprimido = buffer.readUInt32LE(pos + 24);
    const largoNombre = buffer.readUInt16LE(pos + 28);
    const largoExtra = buffer.readUInt16LE(pos + 30);
    const largoComentario = buffer.readUInt16LE(pos + 32);
    if (pos + 46 + largoNombre > buffer.length) return invalido;
    const nombre = buffer.toString("utf8", pos + 46, pos + 46 + largoNombre);
    if (nombre === "[Content_Types].xml") tieneTipos = true;
    if (nombre === "word/document.xml") tieneDocumento = true;
    total += descomprimido;
    if (total > MAX_DESCOMPRIMIDO_BYTES) {
      return "El contenido descomprimido del DOCX supera el límite permitido";
    }
    pos += 46 + largoNombre + largoExtra + largoComentario;
  }

  if (!tieneTipos || !tieneDocumento) {
    return "El archivo no es un documento DOCX válido";
  }
  if (total / buffer.length > MAX_PROPORCION) {
    return "El archivo DOCX tiene una proporción de compresión sospechosa";
  }
  return null;
}
