import { QueryFailedError } from "typeorm";

const UNIQUE_VIOLATION = "23505";

/** ¿El error es una violación de unicidad de PostgreSQL? (dos altas simultáneas con el mismo valor único) */
export function esViolacionUnica(error: unknown): boolean {
  return (
    error instanceof QueryFailedError &&
    (error.driverError as { code?: string } | undefined)?.code === UNIQUE_VIOLATION
  );
}
