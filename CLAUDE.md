# backend_bufete: API NestJS

NestJS 11 · TypeORM 0.3 · PostgreSQL 18 (Docker `bufete-postgres`, `infra/docker-compose.yml`) · Node 24 · JWT (Passport) · Swagger. Prefijo global `/api`, puerto 3000.
Reglas del espacio de trabajo, roles y política de modelos: `../CLAUDE.md`. Plan de producto: `docs/PLAN_CASOS_Y_AGENTES_IA.md`.

## Estructura
- `src/modules/<nombre>/`: `<nombre>.module.ts`, `.controller.ts`, `.service.ts`, `dto/`. Un módulo por dominio.
- `src/entities/`: entidades TypeORM (exportadas en `index.ts`). `synchronize: false`: el esquema cambia **solo** con SQL en `migrations/NNN_nombre.sql` y se refleja en `database.sql`.
- `src/auth/`: JWT, `@Roles(...)`, guards. Roles: `admin` (cuentas y plataforma) | `abogado` (expedientes).
- `src/common/utils/`: utilidades compartidas.

## Convenciones
- Alcance por abogado: `alcanceDe(user)` (`src/common/utils/alcance.ts`) en el controlador; el servicio lo recibe como parámetro y responde 404 a lo ajeno; da 403 si no es abogado. Todo controlador de expedientes lleva `@Roles("abogado")` y `crud-check-plataforma.js` comprueba que el admin recibe 403. La cuenta se vincula con `abogados.usuario_id`.
- Controladores delgados; lógica y filtros de propiedad en el servicio. DTOs con `class-validator`.
- `DELETE` de casos y clientes archiva; solo `?definitivo=true` borra. Paginación, autorización de IA y cola en paralelo: `docs/FASE11_PARALELO_Y_ARCHIVO.md`.
- Errores con excepciones HTTP de Nest; registros con `Logger`, nunca `console.*`.
- Propiedad de datos por abogado: ver `../.claude/rules/roles-y-datos.md`.
- Skills: `bufete-backend-modulo` (cómo crear o cambiar un módulo aquí) y `nestjs-best-practices` (referencia general; ignorar `micro-*`).

## Verificación (antes de cada commit)
1. `npm run build`
2. Con la base levantada y el backend corriendo (`npm run start:dev`):
   - `node scripts/smoke-test.js --compare`
   - `node scripts/crud-check.js`, `crud-check-personas.js`, `crud-check-auth.js` y el `crud-check-<modulo>.js` del módulo tocado (IA: `crud-check-ia.js`; corpus legal: `crud-check-normas.js`; admisión: `crud-check-admision.js`; redacción con IA: `crud-check-redaccion.js`; archivado y autorización: `crud-check-archivo.js`; cola en paralelo: `crud-check-paralelo.js`)
3. Si cambió la API: exportar OpenAPI y `node scripts/openapi-diff.js docs/openapi.baseline.json docs/openapi.nuevo.json`; regenerar baselines solo con aprobación.
   - Suites de IA (o todas, en paralelo) sin gastar cuota ni tocar datos: `bash scripts/pruebas-aisladas.sh <n> <suite...>`. Correo y dos pasos: `CORREO=1 … 8 acceso`; avisos: `CORREO=1 … 9 avisos`; textos legales: `LEGAL=1 … 9 legal` y sin la variable.
No hay Jest: las pruebas son estos scripts. Todo módulo nuevo trae su `scripts/crud-check-<modulo>.js`.

## Despliegue (Railway, desde `master`)
`master` tiene ajustes que esta rama no tiene; conservarlos al fusionar:
- `.npmrc` con `legacy-peer-deps=true`.
- CORS: en `master` la variable es `FRONTEND_URL`; aquí es `CORS_ORIGIN`. Al fusionar, aceptar ambas o actualizar la variable en Railway.

## Operación
- Migraciones: `node scripts/migrar.js` (aplica las pendientes y las anota en `schema_migrations`; `--estado` solo lista). Respaldo con nombre nuevo antes de cada una. `database.sql` se regenera tras cada migración (ver `docs/RESPALDOS.md`).
- Respaldos: `node scripts/respaldo.js` (BD + documentos, conserva 14). Restauración y tarea programada en `docs/RESPALDOS.md`.
- Límite de intentos: con `THROTTLE_EXCLUIR_LOCAL=true` (solo fuera de producción) los scripts desde 127.0.0.1 no se bloquean.

## Pendientes conocidos
- Scripts antiguos en `scripts/legacy/` (sin mantenimiento): decidir si se eliminan.
