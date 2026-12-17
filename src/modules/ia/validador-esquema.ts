import { EsquemaJson } from "./proveedores/llm-provider";

/** Claves que nunca se aceptan en una salida de la IA (contaminación de prototipos). */
export const CLAVES_PROHIBIDAS: ReadonlySet<string> = new Set(["__proto__", "constructor", "prototype"]);

const tiene = (objeto: object, clave: string): boolean => Object.hasOwn(objeto, clave);

/**
 * Validador mínimo de JSON Schema para los esquemas de salida de los agentes: `type` (object, array, string),
 * `required`, `properties`, `items`, `additionalProperties: false`, `maxLength` y `maxItems`. Un tipo desconocido
 * en el esquema es un error, y toda clave prohibida (`__proto__`, `constructor`, `prototype`) en un objeto también.
 * Devuelve la lista de problemas (vacía = válido). Las rutas no incluyen valores: son seguras para registrar.
 */
export function validarEsquema(valor: unknown, esquema: EsquemaJson, ruta = "$"): string[] {
  const problemas: string[] = [];
  if (esquema.type === "string") {
    if (typeof valor !== "string") return [`${ruta}: debe ser texto`];
    if (esquema.maxLength !== undefined && valor.length > esquema.maxLength) {
      problemas.push(`${ruta}: supera ${esquema.maxLength} caracteres`);
    }
    return problemas;
  }
  if (esquema.type === "array") {
    if (!Array.isArray(valor)) return [`${ruta}: debe ser una lista`];
    if (esquema.maxItems !== undefined && valor.length > esquema.maxItems) {
      problemas.push(`${ruta}: supera ${esquema.maxItems} elementos`);
      return problemas;
    }
    if (esquema.items) {
      valor.forEach((elemento, i) => {
        problemas.push(...validarEsquema(elemento, esquema.items as EsquemaJson, `${ruta}[${i}]`));
      });
    }
    return problemas;
  }
  if (esquema.type === "object") {
    if (typeof valor !== "object" || valor === null || Array.isArray(valor)) {
      return [`${ruta}: debe ser un objeto`];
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
  return [`${ruta}: tipo de esquema desconocido`];
}
