import { EsquemaJson, TipoJson } from "./proveedores/llm-provider";

/** Claves que nunca se aceptan en una salida de la IA (contaminación de prototipos). */
export const CLAVES_PROHIBIDAS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const tiene = (objeto: object, clave: string): boolean => Object.hasOwn(objeto, clave);

const TIPOS_CONOCIDOS: ReadonlySet<string> = new Set<TipoJson>(["object", "array", "string", "number", "integer", "null"]);

/** Tipo JSON de un valor; `undefined` para lo que JSON no tiene (NaN, infinito, funciones...). */
function tipoDe(valor: unknown): TipoJson | undefined {
  if (valor === null) return "null";
  if (Array.isArray(valor)) return "array";
  if (typeof valor === "string") return "string";
  if (typeof valor === "number") {
    if (!Number.isFinite(valor)) return undefined;
    return Number.isInteger(valor) ? "integer" : "number";
  }
  if (typeof valor === "object") return "object";
  return undefined;
}

const MENSAJE_TIPO: Record<TipoJson, string> = {
  string: "debe ser texto",
  array: "debe ser una lista",
  object: "debe ser un objeto",
  number: "debe ser un número",
  integer: "debe ser un número entero",
  null: "debe ser nulo",
};

/**
 * Validador mínimo de JSON Schema para los esquemas de salida de los agentes: `type` (object, array, string,
 * number, integer, null, o una unión como `["string", "null"]`), `enum`, `minimum`/`maximum`, `required`, `properties`,
 * `items`, `additionalProperties: false`, `maxLength` y `maxItems`. Un tipo desconocido en el esquema es un error, y
 * toda clave prohibida (`__proto__`, `constructor`, `prototype`) en un objeto también. Devuelve la lista de
 * problemas (vacía = válido). Las rutas no incluyen valores: son seguras para registrar.
 */
export function validarEsquema(valor: unknown, esquema: EsquemaJson, ruta = "$"): string[] {
  const problemas: string[] = [];
  const tipos: string[] = Array.isArray(esquema.type) ? esquema.type : esquema.type ? [esquema.type] : [];
  if (tipos.length === 0 || tipos.some((t) => !TIPOS_CONOCIDOS.has(t))) {
    return [`${ruta}: tipo de esquema desconocido`];
  }
  const tipo = tipoDe(valor);
  // Un entero también es un número (`number` admite 3); `integer` solo admite enteros.
  const admitido = tipo !== undefined && (tipos.includes(tipo) || (tipo === "integer" && tipos.includes("number")));
  if (tipo === undefined || !admitido) {
    return [tipos.length === 1 ? `${ruta}: ${MENSAJE_TIPO[tipos[0] as TipoJson]}` : `${ruta}: tipo no permitido`];
  }
  if (esquema.enum && !esquema.enum.some((permitido) => permitido === valor)) {
    return [`${ruta}: valor no permitido`];
  }
  if (tipo === "null") return problemas;

  if (tipo === "string") {
    const texto = valor as string;
    if (esquema.maxLength !== undefined && texto.length > esquema.maxLength) {
      problemas.push(`${ruta}: supera ${esquema.maxLength} caracteres`);
    }
    return problemas;
  }
  if (tipo === "number" || tipo === "integer") {
    const numero = valor as number;
    if (esquema.minimum !== undefined && numero < esquema.minimum) problemas.push(`${ruta}: menor que ${esquema.minimum}`);
    if (esquema.maximum !== undefined && numero > esquema.maximum) problemas.push(`${ruta}: mayor que ${esquema.maximum}`);
    return problemas;
  }
  if (tipo === "array") {
    const lista = valor as unknown[];
    if (esquema.maxItems !== undefined && lista.length > esquema.maxItems) {
      problemas.push(`${ruta}: supera ${esquema.maxItems} elementos`);
      return problemas;
    }
    if (esquema.items) {
      lista.forEach((elemento, i) => {
        problemas.push(...validarEsquema(elemento, esquema.items as EsquemaJson, `${ruta}[${i}]`));
      });
    }
    return problemas;
  }
  const objeto = valor as Record<string, unknown>;
  for (const clave of Object.getOwnPropertyNames(objeto)) {
    if (CLAVES_PROHIBIDAS.has(clave)) problemas.push(`${ruta}: clave no permitida`);
  }
  for (const clave of esquema.required ?? []) {
    if (!tiene(objeto, clave)) problemas.push(`${ruta}.${clave}: falta`);
  }
  const propiedades = esquema.properties ?? {};
  for (const [clave, sub] of Object.entries(propiedades)) {
    if (tiene(objeto, clave)) {
      problemas.push(...validarEsquema(objeto[clave], sub, `${ruta}.${clave}`));
    }
  }
  if (esquema.additionalProperties === false) {
    for (const clave of Object.keys(objeto)) {
      if (!tiene(propiedades, clave)) problemas.push(`${ruta}.${clave}: no permitido`);
    }
  }
  return problemas;
}
