import { SalidaEspecialista, SalidaEspecialistaIa, SalidaRecepcionista } from "../chat-tipos";
import { MARCA_ABOGADO } from "../mensaje-flujo";

/**
 * Salidas deterministas del proveedor falso para los agentes del chat (Fase 9). Se arman solo con el texto recibido
 * (que ya es anónimo) y los artículos del corpus que se entregan. No hay red ni azar.
 */

const HISTORIAL = /<(historial_[0-9a-f]{8})>([\s\S]*?)<\/\1>/;
const ARTICULOS = /<(articulos_[0-9a-f]{8})>([\s\S]*?)<\/\1>/;
const LINEA_ARTICULO = /^\[\d+\] Norma: (.{1,200}?) \| Artículo: (.{1,30}?) \| Texto:/gm;
const PERSONA = /\[PERSONA_\d{1,9}\]/;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

/** Cita inventada a propósito para probar el verificador de citas. */
const CITA_INVENTADA = { norma: "Ley 603", articulo: "999" };

const FAMILIA =
  /divorcio|matrimoni|esposo|esposa|conyug|hijo|hija|menor|guarda|tenencia|custodia|asistencia familiar|pension|alimento|filiacion|paternidad|familia|memorial/;
const OTRA_RAMA = /penal|delito|laboral|comercial|tributari|transito/;

function sinTildes(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** Último mensaje del abogado dentro del bloque «historial» (la consulta actual). */
export function consultaActual(mensaje: string): string {
  const bloque = HISTORIAL.exec(mensaje)?.[2] ?? "";
  const partes = bloque.split(/\n\n(?=\[(?:abogado|asistente)\] )/);
  for (let i = partes.length - 1; i >= 0; i--) {
    if (partes[i].startsWith(MARCA_ABOGADO)) return partes[i].slice(MARCA_ABOGADO.length);
  }
  return bloque;
}

export function recepcionistaFalsa(mensaje: string): SalidaRecepcionista {
  const consulta = sinTildes(consultaActual(mensaje));
  const esFamilia = FAMILIA.test(consulta);
  const fuera = !esFamilia && OTRA_RAMA.test(consulta);
  const intencion = /memorial|demanda|redact|escrito/.test(consulta)
    ? "redactar"
    : /analiz|revis/.test(consulta)
      ? "analizar_documento"
      : /nuevo asunto|admision/.test(consulta)
        ? "admision"
        : "consulta";
  return {
    especialidad: fuera ? "fuera_de_alcance" : "familia",
    intencion,
    motivo: fuera ? "La consulta no es de Derecho de Familia (proveedor de prueba)" : "Consulta de Derecho de Familia (proveedor de prueba)",
  };
}

export function especialistaFalso(mensaje: string, inventar: boolean): SalidaEspecialistaIa {
  const consulta = consultaActual(mensaje);
  const normal = sinTildes(consulta);
  const bloque = ARTICULOS.exec(mensaje)?.[2] ?? "";
  const articulos = [...bloque.matchAll(LINEA_ARTICULO)].slice(0, 3).map((m) => ({ norma: m[1], articulo: m[2] }));
  const documentos = Number(/^Documentos adjuntos: (\d{1,2})/m.exec(mensaje)?.[1] ?? "0");
  const persona = PERSONA.exec(consulta)?.[0] ?? null;

  const partes: string[] = [];
  partes.push(
    persona
      ? `Sobre el asunto de ${persona}, esta es una orientación de prueba para tu revisión.`
      : "Esta es una orientación de prueba para tu revisión.",
  );
  if (articulos.length > 0) {
    partes.push(...articulos.map((a) => `Conforme al Art. ${a.articulo} de la ${a.norma}, se fundamenta el planteamiento.`));
  } else {
    partes.push("No consta fundamento en los artículos entregados.");
  }
  // La cita inventada va SOLO en `citas` (para probar el verificador y `citasACuidar`): el texto no se funda en ella.
  if (inventar) partes.push(`También intervino ${SEUDONIMO_INVENTADO}.`);

  const pideEscritoSinTipo = /\b(escrito|documento para presentar)\b/.test(normal) && !/memorial|demanda|contestacion|recurso|concilia/.test(normal);
  if (pideEscritoSinTipo) {
    partes.push("¿Qué tipo de documento necesitas? Puedo redactar: demanda, contestación, memorial, recurso o propuesta de conciliación.");
  }
  const tipoPedido = /memorial/.test(normal)
    ? "memorial"
    : /demanda/.test(normal)
      ? "demanda"
      : /contestacion/.test(normal)
        ? "contestacion"
        : /recurso/.test(normal)
          ? "recurso"
          : null;

  const accion: SalidaEspecialista["accionSugerida"] = tipoPedido
    ? { tipo: "redactar", tipoEscrito: tipoPedido, puntosClave: ["Exponer los hechos relevantes del caso.", "Fundar la petición en las normas citadas."] }
    : /nuevo asunto|nuevo cliente|crear cliente|admision/.test(normal)
      ? { tipo: "admision", puntosClave: [] }
    : documentos > 0 && /analiz/.test(normal)
      ? { tipo: "analizar_documento", puntosClave: [] }
      : /revision critica|abogado del diablo/.test(normal)
        ? { tipo: "revision_critica", puntosClave: [] }
        : /dictamen/.test(normal)
          ? { tipo: "dictamen", puntosClave: ["Exponer los antecedentes y la cuestión jurídica."] }
          : /informe/.test(normal)
            ? { tipo: "informe_cliente", puntosClave: ["Explicar los escenarios posibles en lenguaje claro."] }
            : /estrategia probatoria|probatoria/.test(normal)
              ? { tipo: "estrategia_probatoria", puntosClave: ["Identificar el objeto y la carga de la prueba."] }
              : /concilia/.test(normal)
                ? { tipo: "redactar", tipoEscrito: "conciliacion", puntosClave: ["Proponer un acuerdo sobre la asistencia familiar."] }
                : { tipo: "ninguna", puntosClave: [] };

  return {
    respuesta: partes.join("\n"),
    apartados: { fundamento: "", tramite: "", prueba: "", riesgos: "", siguientePaso: "Revisar esta orientación de prueba." },
    citas: [...articulos, CITA_INVENTADA],
    fuentesNoVerificables: /jurisprudencia|auto supremo|sentencia/.test(normal)
      ? ["Jurisprudencia y autos supremos: verifícalos en la fuente oficial (esta versión no los verifica)."]
      : [],
    faltantes: pideEscritoSinTipo
      ? ["Tipo de documento que necesitas."]
      : documentos === 0
        ? ["Ningún documento del caso acompaña la consulta."]
        : [],
    accionSugerida: accion,
    confianza: "media",
  };
}
