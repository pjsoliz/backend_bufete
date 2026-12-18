# backend_bufete: API NestJS

NestJS 11 · TypeORM 0.3 · PostgreSQL 18 (Docker `bufete-postgres`, `infra/docker-compose.yml`) · Node 24 · JWT (Passport) · Swagger. Prefijo global `/api`, puerto 3000.
Reglas del espacio de trabajo, roles y política de modelos: `../CLAUDE.md`. Plan de producto: `docs/PLAN_CASOS_Y_AGENTES_IA.md`.

## Estructura
- `src/modules/<nombre>/`: `<nombre>.module.ts`, `.controller.ts`, `.service.ts`, `dto/`. Un módulo por dominio.
- `src/entities/`: entidades TypeORM (exportadas en `index.ts`). `synchronize: false`: el esquema cambia **solo** con SQL en `migrations/NNN_nombre.sql` y se refleja en `database.sql`.
- `src/auth/`: JWT, `@Roles(...)`, guards. Roles: `admin` | `abogado`.
- `src/common/utils/`: utilidades compartidas.

## Convenciones
- Alcance por abogado: `alcanceDe(user)` (`src/common/utils/alcance.ts`) en el controlador; el servicio lo recibe como parámetro y responde 404 a lo ajeno. La cuenta se vincula con `abogados.usuario_id`.
- Controladores delgados; lógica y filtros de propiedad en el servicio. DTOs con `class-validator`.
- Errores con excepciones HTTP de Nest; registros con `Logger`, nunca `console.*`.
- Propiedad de datos por abogado: ver `../.claude/rules/roles-y-datos.md`.
- Skills: `bufete-backend-modulo` (cómo crear o cambiar un módulo aquí) y `nestjs-best-practices` (referencia general; ignorar `micro-*`).

## Verificación (antes de cada commit)
1. `npm run build`
2. Con la base levantada y el backend corriendo (`npm run start:dev`):
   - `node scripts/smoke-test.js --compare`
   - `node scripts/crud-check.js`, `crud-check-personas.js`, `crud-check-auth.js` y el `crud-check-<modulo>.js` del módulo tocado (IA: `crud-check-ia.js`; corpus legal: `crud-check-normas.js`; admisión: `crud-check-admision.js`; redacción con IA: `crud-check-redaccion.js`)
3. Si cambió la API: exportar OpenAPI y `node scripts/openapi-diff.js docs/openapi.baseline.json docs/openapi.nuevo.json`; regenerar baselines solo con aprobación.
No hay Jest: las pruebas son estos scripts. Todo módulo nuevo trae su `scripts/crud-check-<modulo>.js`.

## Despliegue (Railway, desde `master`)
`master` tiene ajustes que esta rama no tiene; conservarlos al fusionar:
- `.npmrc` con `legacy-peer-deps=true`.
- CORS: en `master` la variable es `FRONTEND_URL`; aquí es `CORS_ORIGIN`. Al fusionar, aceptar ambas o actualizar la variable en Railway.

## Pendientes conocidos
- Scripts sueltos en la raíz (`check_weekends*.js`, `shift_weekends.js`, `test_shift.js`, `generar_hash.js`): decidir si pasan a `scripts/` o se eliminan.
