import { ContenidoBorrador, EvaluacionJuez, InformeContraparte } from "../redaccion-tipos";

/**
 * Salidas deterministas del proveedor falso para los agentes del flujo de redacción (Fase 7). Se arman solo con el
 * texto recibido (que ya es anónimo). No hay red ni azar.
 */

const DOCUMENTO = /<(documento_[0-9a-f]{8})>([\s\S]*?)<\/\1>/g;
const ARTICULOS = /<(articulos_[0-9a-f]{8})>([\s\S]*?)<\/\1>/;
const LINEA_ARTICULO = /^\[\d+\] Norma: (.{1,200}?) \| Artículo: (.{1,30}?) \| Texto:/gm;
const PERSONA = /\[PERSONA_\d{1,9}\]/;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

/** Cita inventada a propósito para probar el verificador de citas. */
export const CITA_INVENTADA = { norma: "Ley 603", articulo: "999" };

const ETIQUETA_TIPO: Record<string, string> = {
  demanda: "demanda",
  contestacion: "contestación",
  memorial: "memorial",
  recurso: "recurso",
  otro: "escrito",
  dictamen: "dictamen jurídico",
  informe_cliente: "informe de viabilidad para el cliente",
  conciliacion: "propuesta de conciliación",
  estrategia_probatoria: "estrategia probatoria",
};

/** Secciones de cada documento de trabajo (Fase 10); los escritos al juez usan Hechos y Fundamentos de derecho. */
const SECCIONES_INTERNAS: Record<string, string[]> = {
  dictamen: ["Antecedentes", "Análisis", "Conclusiones"],
  informe_cliente: ["Resumen del caso", "Qué puede esperar", "Riesgos"],
  conciliacion: ["Hechos relevantes", "Propuesta", "Beneficios para ambas partes"],
  estrategia_probatoria: ["Objeto de la prueba", "Carga de la prueba", "Medios de prueba", "Riesgos y alternativas"],
};

const PETITORIO_INTERNO: Record<string, string[]> = {
  dictamen: ["Revisar la prueba documental disponible antes de presentar el escrito."],
  informe_cliente: ["Reunir los documentos pendientes.", "Confirmar la próxima reunión."],
  conciliacion: ["Acordar el régimen de asistencia familiar.", "Fijar un plazo de respuesta de diez días."],
  estrategia_probatoria: ["Lista de comprobación: reunir la prueba documental.", "Lista de comprobación: identificar testigos."],
};

function documentosDe(mensaje: string): string {
  return [...mensaje.matchAll(DOCUMENTO)].map((m) => m[2]).join("\n");
}

/** Vuelta de corrección: la primera línea del mensaje es `Vuelta: N`. */
export function vueltaDe(mensaje: string): number {
  const m = /^Vuelta: (\d{1,2})/.exec(mensaje);
  return m ? Number(m[1]) : 0;
}

export function redactorFalso(mensaje: string, inventar: boolean): ContenidoBorrador {
  const vuelta = vueltaDe(mensaje);
  const tipo = /^Tipo de escrito: (\w{1,30})/m.exec(mensaje)?.[1] ?? "otro";
  const oraciones = documentosDe(mensaje)
    .split(/(?<=[.!?])\s+/)
    .map((o) => o.replace(/\s+/g, " ").trim())
    .filter((o) => o.length > 0)
    .slice(0, 3)
    .map((o) => o.slice(0, 400));
  const hechos = oraciones.length > 0 ? oraciones.join("\n") : "No constan hechos en los documentos entregados.";
  const bloque = ARTICULOS.exec(mensaje)?.[2] ?? "";
  const articulos = [...bloque.matchAll(LINEA_ARTICULO)].slice(0, 8).map((m) => ({ norma: m[1], articulo: m[2] }));
  const fundamentos = [
    ...articulos.map((a) => `Conforme al Art. ${a.articulo} de la ${a.norma}, se fundamenta la pretensión.`),
    `Asimismo, el Art. ${CITA_INVENTADA.articulo} de la ${CITA_INVENTADA.norma} respalda el interés superior de los hijos.`,
  ].join("\n");
  const contenidoHechos = inventar ? `${hechos}\nTambién intervino ${SEUDONIMO_INVENTADO}.` : hechos;
  const interno = tipo in SECCIONES_INTERNAS;
  const secciones = interno
    ? SECCIONES_INTERNAS[tipo].map((titulo, i) => ({ titulo, contenido: i === 0 ? contenidoHechos : fundamentos }))
    : [
        { titulo: "Hechos", contenido: contenidoHechos },
        { titulo: "Fundamentos de derecho", contenido: fundamentos },
      ];
  if (vuelta > 0) {
    secciones.push({
      titulo: "Correcciones atendidas",
      contenido: `Se atendieron las correcciones obligatorias de la evaluación anterior (vuelta ${vuelta}).`,
    });
  }
  return {
    titulo: `Borrador de ${ETIQUETA_TIPO[tipo] ?? "escrito"}`,
    secciones,
    petitorio: interno ? PETITORIO_INTERNO[tipo] : ["Se admita el presente escrito.", "Se resuelva conforme a derecho."],
    citas: [...articulos, CITA_INVENTADA],
    // Formato de los tribunales (redactor v3): la suma y los otrosíes; el destinatario sale del juzgado del caso. Los
    // documentos de trabajo (dictamen, informe, conciliación, estrategia) no los llevan.
    ...(interno
      ? {}
      : {
          suma: `SOLICITA ${(ETIQUETA_TIPO[tipo] ?? "escrito").toUpperCase()} (PRUEBA)`,
          otrosies: ["Se adjunta la prueba documental que consta en el caso.", "Se señala el domicilio procesal del abogado patrocinante."],
        }),
  };
}

export function contraparteFalsa(mensaje: string): InformeContraparte {
  const persona = PERSONA.exec(documentosDe(mensaje))?.[0] ?? "La otra parte";
  return {
    argumentos: [`${persona} negará los hechos expuestos en el escrito.`],
    excepciones: ["Podría oponer falta de legitimación o litispendencia."],
    pruebasContrarias: ["Declaraciones de testigos que contradigan la versión de los hechos."],
    debilidades: ["Falta prueba documental de los hechos alegados."],
  };
}

export function juezFalso(mensaje: string, exigente: boolean): EvaluacionJuez {
  const vuelta = vueltaDe(mensaje);
  const corregir = exigente || vuelta === 0;
  return {
    puntuaciones: corregir
      ? { requisitosFormales: 14, fundamentoNormativo: 15, coherencia: 10, interesSuperior: 10, prueba: 9, claridad: 6 }
      : { requisitosFormales: 18, fundamentoNormativo: 21, coherencia: 13, interesSuperior: 13, prueba: 12, claridad: 9 },
    hallazgosCriticos: corregir ? ["El borrador cita una norma que no consta en los artículos entregados."] : [],
    correccionesObligatorias: corregir
      ? ["Corregir la cita sin respaldo en los artículos entregados.", "Detallar la prueba de cada hecho."]
      : [],
    riesgo: exigente ? "alto" : vuelta === 0 ? "medio" : "bajo",
  };
}
