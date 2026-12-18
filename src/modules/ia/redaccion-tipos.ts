/**
 * Formas de los datos del flujo de redacción (Fase 7) que comparten la cola de IA y el módulo `redaccion`.
 * Todo lo que viene de la IA o del contexto de un paso es texto ANÓNIMO.
 */

export interface SeccionBorrador {
  titulo: string;
  contenido: string;
}

export interface CitaDeclarada {
  norma: string;
  articulo: string;
}

/** Salida del agente `redactor`. */
export interface ContenidoBorrador {
  titulo: string;
  secciones: SeccionBorrador[];
  petitorio: string[];
  citas: CitaDeclarada[];
  /** Formato forense (redactor v3, opcionales): suma, destinatario y otrosíes. */
  suma?: string;
  destinatario?: string;
  otrosies?: string[];
}

/** Salida del agente `contraparte`. */
export interface InformeContraparte {
  argumentos: string[];
  excepciones: string[];
  pruebasContrarias: string[];
  debilidades: string[];
}

/** Salida del agente `juez`. */
export interface EvaluacionJuez {
  puntuaciones: {
    requisitosFormales: number;
    fundamentoNormativo: number;
    coherencia: number;
    interesSuperior: number;
    prueba: number;
    claridad: number;
  };
  hallazgosCriticos: string[];
  correccionesObligatorias: string[];
  riesgo: "bajo" | "medio" | "alto";
}

/** Artículo del corpus legal (público) que se pasa al Redactor. */
export interface ArticuloRecuperado {
  norma: string;
  numeroNorma: string | null;
  articulo: string;
  texto: string;
}

/** Entrada anónima de un paso del flujo, guardada en `ia_tareas.contexto`. */
export interface ContextoFlujo {
  tipoEscrito: string;
  /** Instrucciones del abogado, ya anonimizadas. */
  instrucciones: string | null;
  articulos: ArticuloRecuperado[];
  /** Redactor en una vuelta de corrección: el borrador anterior. Contraparte y juez: el borrador que atacan o evalúan. */
  borrador: ContenidoBorrador | null;
  informe: InformeContraparte | null;
  evaluacion: EvaluacionJuez | null;
  /**
   * Sugerencias del análisis automático del documento recibido (puntos clave del analista, anónimos). Son DATOS de
   * una salida de IA sobre un documento de la otra parte, no instrucciones del abogado: van en su propio bloque.
   */
  analisis?: string | null;
}

export const TIPOS_ESCRITO = ["demanda", "contestacion", "memorial", "recurso", "otro"] as const;
export const MAX_VUELTAS = 2;

function lista(titulo: string, items: string[]): string {
  return items.length === 0 ? "" : `${titulo}:\n${items.map((i) => `- ${i}`).join("\n")}\n`;
}

/**
 * Texto editable de un borrador: `# Título`, `## Sección` y el contenido debajo; el petitorio como lista.
 * Es el formato del editor y de la exportación a Word (las líneas `#` y `##` salen en negrita).
 */
export function textoDeBorrador(c: ContenidoBorrador): string {
  const partes = [`# ${c.titulo}`];
  for (const s of c.secciones) partes.push(`## ${s.titulo}\n${s.contenido}`);
  if (c.petitorio.length > 0) partes.push(`## Petitorio\n${c.petitorio.map((p) => `- ${p}`).join("\n")}`);
  return partes.join("\n\n");
}

export function textoDeInforme(i: InformeContraparte): string {
  return [
    lista("Argumentos", i.argumentos),
    lista("Excepciones", i.excepciones),
    lista("Pruebas contrarias", i.pruebasContrarias),
    lista("Debilidades", i.debilidades),
  ]
    .filter((x) => x)
    .join("\n");
}

export function textoDeEvaluacion(e: EvaluacionJuez): string {
  const p = e.puntuaciones;
  return [
    `Puntuaciones: requisitos formales ${p.requisitosFormales}/20, fundamento normativo ${p.fundamentoNormativo}/25, coherencia ${p.coherencia}/15, interés superior ${p.interesSuperior}/15, prueba ${p.prueba}/15, claridad ${p.claridad}/10.`,
    `Riesgo: ${e.riesgo}.`,
    lista("Hallazgos críticos", e.hallazgosCriticos),
    lista("Correcciones obligatorias", e.correccionesObligatorias),
  ]
    .filter((x) => x)
    .join("\n");
}

/** ¿El valor guardado en `ia_tareas.contexto` tiene la forma esperada? */
export function esContextoFlujo(v: unknown): v is ContextoFlujo {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return typeof o.tipoEscrito === "string" && Array.isArray(o.articulos) && "borrador" in o && "informe" in o;
}

/* ---------------------------------------------------------------------------------------------------------------
 * Análisis del documento recibido (Fase 8). Todo lo que viene del agente `analista` es texto ANÓNIMO.
 * ------------------------------------------------------------------------------------------------------------- */

export const TIPOS_DOCUMENTO = ["demanda", "contestacion", "notificacion", "resolucion", "memorial", "otro"] as const;
export const TIPOS_RESPUESTA = ["contestacion", "memorial", "recurso", "otro", "ninguna"] as const;
export const URGENCIAS = ["baja", "media", "alta"] as const;

export type TipoDocumento = (typeof TIPOS_DOCUMENTO)[number];
export type TipoRespuesta = (typeof TIPOS_RESPUESTA)[number];
export type Urgencia = (typeof URGENCIAS)[number];

/** Salida del agente `analista`. */
export interface SalidaAnalista {
  tipoDocumento: TipoDocumento;
  resumen: string;
  peticiones: string[];
  plazos: { descripcion: string; plazo: string; fundamento: string | null }[];
  normasCitadas: CitaDeclarada[];
  vicios: { descripcion: string; gravedad: "leve" | "grave" }[];
  perspectivas: {
    abogado: { fortalezas: string[]; debilidades: string[]; estrategia: string[] };
    contraparte: { argumentosProbables: string[] };
    juez: { observaciones: string[]; riesgos: string[] };
  };
  respuestaSugerida: { tipoEscrito: TipoRespuesta; puntosClave: string[] };
  urgencia: Urgencia;
}

/** Entrada anónima de la tarea del analista, guardada en `ia_tareas.contexto` (nada personal: catálogo y corpus). */
export interface ContextoAnalisis {
  /** Nombre del tipo de caso del catálogo, si se conoce. */
  tipoProceso: string | null;
  articulos: ArticuloRecuperado[];
}

/** ¿El valor guardado en `ia_tareas.contexto` de un analista tiene la forma esperada? */
export function esContextoAnalisis(v: unknown): v is ContextoAnalisis {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (o.tipoProceso === null || typeof o.tipoProceso === "string") && Array.isArray(o.articulos);
}

/** Todos los textos de un análisis, para buscar citas «Art. N de la Ley N» dentro del texto. */
export function textoDeAnalisis(a: SalidaAnalista): string {
  const partes: string[] = [a.resumen, ...a.peticiones];
  for (const p of a.plazos) partes.push(p.descripcion, p.plazo, p.fundamento ?? "");
  for (const v of a.vicios) partes.push(v.descripcion);
  const p = a.perspectivas;
  partes.push(
    ...p.abogado.fortalezas,
    ...p.abogado.debilidades,
    ...p.abogado.estrategia,
    ...p.contraparte.argumentosProbables,
    ...p.juez.observaciones,
    ...p.juez.riesgos,
    ...a.respuestaSugerida.puntosClave,
  );
  return partes.join("\n");
}
