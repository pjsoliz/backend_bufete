/**
 * El proceso trabaja en UTC, igual que la sesión de PostgreSQL: así un `TIMESTAMP` sin zona se lee con la misma hora
 * con la que se guardó, también en un equipo local en otra zona. Debe ser la primera importación de `main.ts`.
 */
process.env.TZ = "UTC";
