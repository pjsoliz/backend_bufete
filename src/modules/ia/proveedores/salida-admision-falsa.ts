/**
 * Salida determinista del agente `admision` para el proveedor falso, armada SOLO con el texto anonimizado recibido:
 * tipo de proceso por palabras clave, partes a partir de `[PERSONA_n]` (roles por orden de aparición y contacto según
 * los `[TELEFONO_n]` y `[CORREO_n]` más cercanos), hijos a partir de `[MENOR_n]` y campos faltantes calculados.
 * No es inteligencia: sirve para probar el circuito completo sin proveedor real.
 */

const PERSONA = /\[PERSONA_\d{1,9}\]/g;
const TELEFONO = /\[TELEFONO_\d{1,9}\]/g;
const CORREO = /\[CORREO_\d{1,9}\]/g;
// Se excluye el seudónimo de una edad («de [MENOR_n] años»): el nombre del menor es el que cuenta.
const MENOR = /(?<!\bde\s{1,5})\[MENOR_\d{1,9}\]/g;
const FECHA = /\[FECHA_\d{1,9} \(\d{4}\)\]/g;
const JUZGADO = /\[JUZGADO_\d{1,9}\]/;
const CAUSA = /\[CAUSA_\d{1,9}\]/;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

/** Hasta dónde mira, desde una mención de una persona, para encontrar su teléfono o correo. */
const VENTANA_CONTACTO = 250;

type TipoProceso = "divorcio" | "asistencia_familiar" | "guarda" | "filiacion" | "violencia" | "otro";

const PALABRAS_CLAVE: readonly (readonly [TipoProceso, RegExp])[] = [
  ["divorcio", /divorcio|disolucion del vinculo/],
  ["asistencia_familiar", /asistencia familiar|pension/],
  ["guarda", /guarda|tenencia|custodia/],
  ["filiacion", /filiacion|paternidad|reconocimiento de hij/],
  ["violencia", /violencia|agresion|maltrato/],
];

const PRETENSION: Record<TipoProceso, string> = {
  divorcio: "Disolución del vínculo matrimonial (propuesta del proveedor de prueba)",
  asistencia_familiar: "Fijación de asistencia familiar (propuesta del proveedor de prueba)",
  guarda: "Definición de la guarda de los hijos (propuesta del proveedor de prueba)",
  filiacion: "Declaración de filiación (propuesta del proveedor de prueba)",
  violencia: "Medidas de protección por violencia (propuesta del proveedor de prueba)",
  otro: "Pretensión no determinada (propuesta del proveedor de prueba)",
};

function unicos(valores: string[]): string[] {
  return [...new Set(valores)];
}

function sinTildes(texto: string): string {
  return texto.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

function redondear(n: number): number {
  return Math.round(Math.min(1, Math.max(0, n)) * 100) / 100;
}

interface Mencion {
  posicion: number;
  persona: string;
}

export function admisionFalsa(texto: string, inventar: boolean): unknown {
  const normal = sinTildes(texto);
  const coincidencia = PALABRAS_CLAVE.find(([, re]) => re.test(normal));
  const tipoProceso: TipoProceso = coincidencia ? coincidencia[0] : "otro";

  const menciones: Mencion[] = [...texto.matchAll(PERSONA)].map((m) => ({
    posicion: m.index ?? 0,
    persona: m[0],
  }));
  const personas = unicos(menciones.map((m) => m.persona)).slice(0, 8);

  // Contacto: el primer teléfono o correo entre una mención de la persona y la siguiente mención de cualquiera.
  const contactos = new Map<string, { telefono: string | null; correo: string | null }>();
  for (const persona of personas) contactos.set(persona, { telefono: null, correo: null });
  menciones.forEach((m, i) => {
    const contacto = contactos.get(m.persona);
    if (!contacto) return;
    const fin = Math.min(menciones[i + 1]?.posicion ?? texto.length, m.posicion + VENTANA_CONTACTO);
    const ventana = texto.slice(m.posicion, fin);
    contacto.telefono ??= ventana.match(TELEFONO)?.[0] ?? null;
    contacto.correo ??= ventana.match(CORREO)?.[0] ?? null;
  });

  const partes = personas.map((nombre, i) => ({
    rol: i === 0 ? "demandante" : i === 1 ? "demandado" : "interviniente",
    nombre,
    telefono: contactos.get(nombre)?.telefono ?? null,
    correo: contactos.get(nombre)?.correo ?? null,
  }));
  if (inventar) partes.push({ rol: "interviniente", nombre: SEUDONIMO_INVENTADO, telefono: null, correo: null });

  const oraciones = texto
    .split(/(?<=[.!?])\s+/)
    .map((o) => o.replace(/\s+/g, " ").trim())
    .filter((o) => o.length > 0);
  const hechos = oraciones.slice(0, 5).map((o) => o.slice(0, 400));
  const bienes = oraciones
    .filter((o) => /\b(?:inmueble|vehiculo|casa|terreno|lote|bienes?)\b/.test(sinTildes(o)))
    .slice(0, 3)
    .map((o) => o.slice(0, 300));

  const fechasClave = unicos(texto.match(FECHA) ?? [])
    .slice(0, 6)
    .map((fecha) => ({ fecha, descripcion: "Fecha mencionada en los documentos" }));

  const menores = unicos(texto.match(MENOR) ?? []);
  const juzgado = texto.match(JUZGADO)?.[0] ?? null;
  const nurej = texto.match(CAUSA)?.[0] ?? null;

  const urgencia =
    /violencia|urgente|urgencia/.test(normal)
      ? "alta"
      : tipoProceso === "asistencia_familiar" || tipoProceso === "guarda"
        ? "media"
        : "baja";

  const camposFaltantes: string[] = [];
  if (tipoProceso === "otro") camposFaltantes.push("tipoProceso");
  if (personas.length === 0) camposFaltantes.push("partes");
  else {
    if (!partes[0].telefono) camposFaltantes.push("telefono");
    if (!partes[0].correo) camposFaltantes.push("correo");
  }
  if (hechos.length === 0) camposFaltantes.push("hechos");
  if (fechasClave.length === 0) camposFaltantes.push("fechasClave");
  if (menores.length === 0) camposFaltantes.push("hijos");
  if (!juzgado) camposFaltantes.push("juzgado");
  if (!nurej) camposFaltantes.push("nurej");

  // Cita de primera atención (admisión v2): la fecha solo si el documento dice «cita para el <fecha>».
  const fechaCita = /cita para el (\[FECHA_\d{1,9} \(\d{4}\)\])/.exec(texto)?.[1] ?? null;
  const cita = {
    motivo: `Primera atención del asunto (${tipoProceso}); propuesta del proveedor de prueba`,
    urgencia,
    fechaMencionada: fechaCita,
  };

  return {
    tipoProceso,
    partes,
    hechos,
    pretension: PRETENSION[tipoProceso],
    fechasClave,
    hijos: { cantidad: menores.length > 0 ? menores.length : null, edades: [] },
    bienes,
    urgencia,
    juzgado,
    nurej,
    camposFaltantes,
    cita,
    confianza: {
      tipoProceso: coincidencia ? 0.8 : 0.3,
      partes: redondear(0.4 + 0.2 * personas.length),
      hechos: redondear(0.3 + 0.1 * hechos.length),
    },
  };
}
