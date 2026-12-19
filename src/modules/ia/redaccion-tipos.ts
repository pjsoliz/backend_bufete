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

/** Escritos dirigidos al juez (llevan suma, destinatario, NUREJ, «por tanto», otrosíes y firma en el Word forense). */
export const TIPOS_ESCRITO_JUDICIALES = ["demanda", "contestacion", "memorial", "recurso", "otro"] as const;
/**
 * Documentos de trabajo (Fase 10): dictamen jurídico interno, informe de viabilidad para el cliente, propuesta de
 * conciliación y estrategia probatoria. No van dirigidos al juez: el Word forense los saca como documento interno y no
 * exigen NUREJ.
 */
export const TIPOS_ESCRITO_INTERNOS = ["dictamen", "informe_cliente", "conciliacion", "estrategia_probatoria"] as const;
export const TIPOS_ESCRITO = [...TIPOS_ESCRITO_JUDICIALES, ...TIPOS_ESCRITO_INTERNOS] as const;

/** ¿El escrito va dirigido al juez? Los de trabajo (dictamen, informe, conciliación, estrategia) no. */
export function esEscritoJudicial(tipo: string): boolean {
  return (TIPOS_ESCRITO_JUDICIALES as readonly string[]).includes(tipo);
}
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
  /** `explicacion` (analista v2): qué dispone el artículo y por qué importa al caso. */
  normasCitadas: (CitaDeclarada & { explicacion?: string })[];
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
  for (const n of a.normasCitadas) partes.push(n.explicacion ?? "");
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

/* ---------------------------------------------------------------------------------------------------------------
 * Revisión crítica (Fase 10). Todo lo que viene del agente `revisor_critico` es texto ANÓNIMO.
 * ------------------------------------------------------------------------------------------------------------- */

export const REVISORES = ["catedratico", "abogado_contrario", "juez"] as const;
export const SEVERIDADES = ["rojo", "amarillo", "verde"] as const;

export type Revisor = (typeof REVISORES)[number];
export type Severidad = (typeof SEVERIDADES)[number];

export interface HallazgoRevision {
  descripcion: string;
  /** Revisores que lo señalan: rojo = los tres (o un error grave); amarillo = algunos; verde = forma o coherencia. */
  revisores: Revisor[];
  severidad: Severidad;
  /** Fragmento del texto revisado al que se refiere (opcional). */
  fragmento?: string;
  sugerencia: string;
}

/** Salida del agente `revisor_critico`: tres revisores independientes y un coordinador que reúne y clasifica. */
export interface SalidaRevisor {
  resumen: string;
  hallazgos: HallazgoRevision[];
  fortalezas: string[];
  veredicto: string;
}

/**
 * Entrada anónima de la tarea del revisor, guardada en `ia_tareas.contexto`. Con `origen` `documento` el texto viaja
 * como documento de la tarea (pasa la guardia); con `borrador` va aquí, ya anónimo.
 */
export interface ContextoRevision {
  tipo: "revision";
  origen: "borrador" | "documento";
  /** Tipo de escrito del borrador (público); null si el origen es un documento. */
  tipoEscrito: string | null;
  /** Nombre del tipo de caso del catálogo (público). */
  tipoProceso: string | null;
  /** Texto ANÓNIMO del borrador a revisar; null si el origen es un documento. */
  texto: string | null;
  /** Artículos del corpus (públicos) relacionados con el texto. */
  articulos: ArticuloRecuperado[];
  /** Citas «Art. N de la Ley N» que ya traía el texto revisado (se verifican al terminar). */
  citasDelTexto: CitaDeclarada[];
  /** Borrador sin editar: seudónimos enviados en el flujo de redacción original (los únicos que se rehidratan). */
  seudonimosOrigen?: string[];
}

export function esContextoRevision(v: unknown): v is ContextoRevision {
  if (v === null || typeof v !== "object") return false;
  const o = v as Record<string, unknown>;
  return (
    o.tipo === "revision" &&
    (o.origen === "borrador" || o.origen === "documento") &&
    Array.isArray(o.articulos) &&
    Array.isArray(o.citasDelTexto) &&
    (o.texto === null || typeof o.texto === "string") &&
    (o.tipoEscrito === null || typeof o.tipoEscrito === "string") &&
    (o.tipoProceso === null || typeof o.tipoProceso === "string")
  );
}

/** Todos los textos de una revisión, para buscar citas «Art. N de la Ley N» dentro del texto. */
export function textoDeRevision(r: SalidaRevisor): string {
  const partes: string[] = [r.resumen, r.veredicto, ...r.fortalezas];
  for (const h of r.hallazgos) partes.push(h.descripcion, h.fragmento ?? "", h.sugerencia);
  return partes.join("\n");
}
