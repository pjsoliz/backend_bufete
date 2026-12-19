import { SalidaRevisor } from "../redaccion-tipos";
import { CITA_INVENTADA } from "./salida-redaccion-falsa";

/**
 * Salida determinista del proveedor falso para el agente `revisor_critico` (Fase 10). Se arma solo con el texto recibido
 * (ya anónimo): sin red ni azar. Devuelve hallazgos de las tres severidades (rojo: los tres revisores; amarillo: dos;
 * verde: uno, de forma). Con el escenario `exigente` todos los hallazgos son rojos; con `inventa` uno menciona un
 * seudónimo que no se envió.
 */

const TEXTO = /<(?:documento|borrador)_[0-9a-f]{8}>([\s\S]*?)<\/(?:documento|borrador)_[0-9a-f]{8}>/;
const PERSONA = /\[PERSONA_\d{1,9}\]/;

/** Seudónimo con buena forma que ninguna petición envía nunca (escenario `inventa`). */
const SEUDONIMO_INVENTADO = "[PERSONA_999999]";

function primeraOracion(texto: string): string {
  const limpio = texto.replace(/^#{1,3} .*$/gm, " ").replace(/\s+/g, " ").trim();
  const oracion = limpio.split(/(?<=[.!?])\s+/)[0] ?? "";
  return oracion.slice(0, 200);
}

export function revisorFalso(mensaje: string, inventar: boolean, exigente: boolean): SalidaRevisor {
  const texto = TEXTO.exec(mensaje)?.[1] ?? "";
  const persona = PERSONA.exec(texto)?.[0] ?? "la parte";
  const citaInventada = new RegExp(`Art\\. ${CITA_INVENTADA.articulo} de la ${CITA_INVENTADA.norma}`).test(texto);
  const fragmento = primeraOracion(texto);
  const tipo = /^Tipo de escrito: (\w{1,30})/m.exec(mensaje)?.[1] ?? "no consta";

  const hallazgos: SalidaRevisor["hallazgos"] = [
    {
      descripcion: citaInventada
        ? `La cita del Art. ${CITA_INVENTADA.articulo} de la ${CITA_INVENTADA.norma} no tiene respaldo en los artículos entregados.`
        : "El texto no precisa el fundamento normativo de la petición principal.",
      revisores: ["catedratico", "abogado_contrario", "juez"],
      severidad: "rojo",
      ...(fragmento ? { fragmento } : {}),
      sugerencia: "Fundamenta la petición solo con artículos verificados del corpus.",
    },
    {
      descripcion: `La prueba de los hechos que atañen a ${persona} es insuficiente.`,
      revisores: exigente ? ["catedratico", "abogado_contrario", "juez"] : ["abogado_contrario", "juez"],
      severidad: exigente ? "rojo" : "amarillo",
      sugerencia: "Detalla qué documento o testigo respalda cada hecho.",
    },
    {
      descripcion: inventar
        ? `La redacción repite datos de ${SEUDONIMO_INVENTADO} sin ordenar los hechos.`
        : "La redacción repite ideas y conviene ordenar los hechos cronológicamente.",
      revisores: exigente ? ["catedratico", "abogado_contrario", "juez"] : ["catedratico"],
      severidad: exigente ? "rojo" : "verde",
      sugerencia: "Reordena los párrafos y elimina las repeticiones.",
    },
  ];
  return {
    resumen: `Revisión crítica de prueba (${tipo}) del texto recibido: ${hallazgos.length} hallazgos.`,
    hallazgos,
    fortalezas: ["El texto identifica con claridad lo que se pide."],
    veredicto: "Puede usarse después de corregir los hallazgos rojos y comprobar los amarillos (proveedor de prueba).",
  };
}
