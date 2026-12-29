import { TextoLegal } from "./legal.types";

/** Lee el Markdown mínimo de `legal/`: un título, secciones con `##`, párrafos (uno por línea) y listas con `- `. */
export function leerTexto(texto: string): TextoLegal {
  const salida: TextoLegal = { titulo: "", secciones: [] };
  for (const linea of texto.split("\n").map((l) => l.trim()).filter(Boolean)) {
    if (linea.startsWith("# ")) {
      salida.titulo = linea.slice(2);
      continue;
    }
    if (linea.startsWith("## ")) {
      salida.secciones.push({ titulo: linea.slice(3), bloques: [] });
      continue;
    }
    const seccion = salida.secciones[salida.secciones.length - 1];
    if (!seccion) throw new Error("Texto legal mal formado: hay contenido antes de la primera sección");
    const tipo = linea.startsWith("- ") ? "lista" : "parrafo";
    const ultimo = seccion.bloques[seccion.bloques.length - 1];
    if (tipo === "lista" && ultimo?.tipo === "lista") ultimo.lineas.push(linea.slice(2));
    else seccion.bloques.push({ tipo, lineas: [tipo === "lista" ? linea.slice(2) : linea] });
  }
  return salida;
}
