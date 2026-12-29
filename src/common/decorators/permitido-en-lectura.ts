import { SetMetadata } from "@nestjs/common";

export const PERMITIDO_EN_LECTURA = "permitidoEnLectura";

/** La ruta escribe, pero sigue disponible con la suscripción en solo lectura (cuenta propia, exportar y borrar datos). */
export const PermitidoEnLectura = () => SetMetadata(PERMITIDO_EN_LECTURA, true);
