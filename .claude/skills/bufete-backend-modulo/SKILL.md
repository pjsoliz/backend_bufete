---
name: bufete-backend-modulo
description: Cómo crear o modificar un módulo del backend NestJS del Bufete Genesis (src/modules/<nombre>), incluidas entidades, migraciones SQL, filtros por abogado y su script crud-check. Úsala siempre que toques controladores, servicios, DTOs, entidades o migraciones de backend_bufete.
---

# Módulo de backend (Bufete Genesis)

## Antes de escribir
1. Lee un módulo vecino parecido como modelo (p. ej. `src/modules/casos/` o `src/modules/clientes/`) y sigue su forma, no una plantilla genérica.
2. Comprueba si el cambio altera rutas, campos o respuestas existentes. Si sí: detente y pide aprobación; el frontend consume esta API.

## Estructura
```
src/modules/<nombre>/
  <nombre>.module.ts       TypeOrmModule.forFeature([...]), exporta el servicio solo si otro módulo lo usa
  <nombre>.controller.ts   rutas + @Roles(...) + DTOs; sin lógica de negocio
  <nombre>.service.ts      lógica, consultas, filtros de propiedad, excepciones HTTP
  dto/<nombre>.dto.ts      Create/Update con class-validator; Update con campos opcionales
```
Registrar el módulo en `src/app.module.ts`. Entidad nueva en `src/entities/` y en `src/entities/index.ts`.

## Base de datos
- `synchronize: false`. Todo cambio de esquema = `migrations/NNN_<tema>.sql` (idempotente: `IF NOT EXISTS`) + actualizar `database.sql`.
- Nombres de columnas en snake_case en SQL y `@Column({ name: '...' })` en la entidad si difieren.
- Evitar N+1: `relations` o `QueryBuilder` con `leftJoinAndSelect` en listados.
- Operaciones de varias tablas dentro de una transacción.

## Propiedad de datos (obligatorio en clientes, casos, citas, documentos)
- El servicio recibe el usuario autenticado (`{ id, rol }`) desde el controlador.
- `rol === 'admin'` → sin filtro. `abogado` → `where: { abogado: { id: usuario.abogadoId } }` (ajustar al modelo real de la relación usuario-abogado).
- Recurso ajeno por id → `NotFoundException`. En altas, el abogado responsable sale del token.

## Calidad
- Sin `any`, sin `console.*` (usar `new Logger(Clase.name)`), sin `@ts-ignore`.
- Mensajes de error al usuario en español; nunca incluir datos personales en logs.
- Decoradores Swagger (`@ApiTags`, `@ApiOperation`) en el controlador.

## Script de verificación
Crea `scripts/crud-check-<nombre>.js` copiando la forma de `scripts/crud-check-personas.js`:
- Registros temporales con prefijo `ZZ-CHECK` y borrado al final.
- Casos: alta, lectura, cambio, baja, validaciones 400, 401 sin token, 403 por rol, y **aislamiento**: el abogado A no ve ni edita lo del abogado B (404).

## Terminar
`npm run build` → backend corriendo → `smoke-test.js --compare` + crud-checks. Informa qué pasó y qué no pudiste ejecutar.
