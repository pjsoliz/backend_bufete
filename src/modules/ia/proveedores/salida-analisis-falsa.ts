import { SalidaAnalista, TipoDocumento, TipoRespuesta } from "../redaccion-tipos";
import { CITA_INVENTADA } from "./salida-redaccion-falsa";

/**
 * Salida determinista del proveedor falso para el agente `analista` (Fase 8). Se arma solo con el texto recibido (ya
 * anónimo): sin red ni azar. Cita un artículo recuperado del corpus (si lo hay) y otro inventado a propósito para
 * probar el verificador de citas.
 */

const DOCUMENTO = /<(documento_[0-9a-f]{8})>([\s\S]*?)<\/\1>/g;
const ARTICULOS = /<(articulos_[0-9a-f]{8})>([\s\S]*?)<\/\1>/;
const LINEA_ARTICULO = /^\[\d+\] Norma: (.{1,200}?) \| Artículo: (.{1,30}?) \| Texto:/gm;
const PERSONA = /\[PERSONA_\d{1,9}\]/;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

function tipoDe(texto: string): TipoDocumento {
  const t = texto.toLowerCase();
  if (/\bdemanda\b/.test(t)) return "demanda";
  if (/\bnotific/.test(t)) return "notificacion";
  if (/\b(resoluci[oó]n|auto|sentencia)\b/.test(t)) return "resolucion";
  if (/\bcontesta/.test(t)) return "contestacion";
  if (/\bmemorial\b/.test(t)) return "memorial";
  return "otro";
}

const RESPUESTA: Record<TipoDocumento, TipoRespuesta> = {
  demanda: "contestacion",
  contestacion: "memorial",
  notificacion: "memorial",
  resolucion: "recurso",
  memorial: "memorial",
  otro: "otro",
};

export function analistaFalso(mensaje: string, inventar: boolean): SalidaAnalista {
  const documento = [...mensaje.matchAll(DOCUMENTO)].map((m) => m[2]).join("\n");
  const tipo = tipoDe(documento);
  const persona = PERSONA.exec(documento)?.[0] ?? "la otra parte";
  const oraciones = documento
    .split(/(?<=[.!?])\s+/)
    .map((o) => o.replace(/\s+/g, " ").trim())
    .filter((o) => o.length > 0)
    .slice(0, 3)
    .map((o) => o.slice(0, 400));
  const bloque = ARTICULOS.exec(mensaje)?.[2] ?? "";
  const real = [...bloque.matchAll(LINEA_ARTICULO)].slice(0, 1).map((m) => ({
    norma: m[1],
    articulo: m[2],
    explicacion: "Disposición de prueba del proveedor falso: indica por qué importa este artículo al caso.",
  }));
  const citadas: SalidaAnalista["normasCitadas"] = [...real, CITA_INVENTADA];
  const resumen = oraciones.length > 0 ? oraciones.join(" ") : "El documento no tiene texto legible.";
  return {
    tipoDocumento: tipo,
    resumen: inventar ? `${resumen} También se menciona a ${SEUDONIMO_INVENTADO}.` : resumen,
    peticiones: ["Que se admita el documento y se corra traslado a la otra parte.", "Que se resuelva conforme a derecho."],
    plazos: [
      {
        descripcion: "Responder al documento recibido",
        plazo: "10 días hábiles desde la notificación",
        fundamento: real.length > 0 ? `Art. ${real[0].articulo} de la ${real[0].norma}` : null,
      },
    ],
    normasCitadas: citadas,
    vicios: [
      { descripcion: "No se acompaña toda la prueba documental que el escrito invoca.", gravedad: "leve" },
      { descripcion: `La cita del Art. ${CITA_INVENTADA.articulo} de la ${CITA_INVENTADA.norma} no tiene respaldo.`, gravedad: "grave" },
    ],
    perspectivas: {
      abogado: {
        fortalezas: ["Los hechos principales constan en el documento."],
        debilidades: ["Falta prueba que respalde algunos hechos."],
        estrategia: ["Responder dentro del plazo y ofrecer la prueba documental disponible."],
      },
      contraparte: {
        argumentosProbables: [`${persona} negará los hechos y pedirá que se rechace la pretensión.`],
      },
      juez: {
        observaciones: ["Verificará el cumplimiento de los requisitos formales y el plazo."],
        riesgos: ["Rechazo por falta de prueba o por una fundamentación normativa insuficiente."],
      },
    },
    respuestaSugerida: {
      tipoEscrito: RESPUESTA[tipo],
      puntosClave: [
        `Negar los hechos que alega ${persona} y exigir la prueba.`,
        "Invocar el interés superior de los hijos.",
        ...(inventar ? [`Mencionar a ${SEUDONIMO_INVENTADO}.`] : []),
      ],
    },
    urgencia: tipo === "notificacion" || tipo === "resolucion" ? "alta" : "media",
  };
}
