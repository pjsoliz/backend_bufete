import { EntityManager } from "typeorm";

/**
 * ¿La ficha de abogado guarda algún expediente? Solo responde sí o no. Mientras los tenga no se borra ni la ficha ni su
 * cuenta: se perderían datos de clientes, o la ficha quedaría suelta y alguien podría vincularla a otra cuenta.
 */
export async function tieneExpedientes(manager: EntityManager, abogadoId: string): Promise<boolean> {
  const [fila]: { hay: boolean }[] = await manager.query(
    `SELECT EXISTS (SELECT 1 FROM clientes WHERE abogado_id = $1)
         OR EXISTS (SELECT 1 FROM casos WHERE abogado_id = $1)
         OR EXISTS (SELECT 1 FROM citas WHERE abogado_id = $1)
         OR EXISTS (SELECT 1 FROM ia_conversaciones WHERE abogado_id = $1) AS hay`,
    [abogadoId],
  );
  return fila.hay;
}

export const CUERPO_CON_EXPEDIENTES = {
  statusCode: 409,
  error: "Conflict",
  codigo: "cuenta_con_expedientes",
  message: "Este abogado tiene expedientes guardados y no se puede eliminar. Suspende su cuenta: pierde el acceso y no se borra nada.",
};
