import { Not } from "typeorm";

/**
 * Estado interno de un caso que todavía es una admisión (borrador sin cliente). Nunca lo acepta la API de casos:
 * los DTO validan contra `ESTADOS_CASO`, que no lo incluye. Una admisión solo existe dentro de `/admisiones`.
 */
export const ESTADO_ADMISION = "admision";

/** Condición de TypeORM para dejar fuera las admisiones en `find`, `findOne`, `count` y `update`. */
export const SIN_ADMISIONES = Not(ESTADO_ADMISION);
