# AUDITORÍA TÉCNICA DEL BACKEND
**Sistema de Gestión de Citas - Bufete Genesis Integrales**
**Fecha:** Octubre 2026 | **Entorno de ejecución:** Node.js v24.16.0 | **Rama:** `mejoras`

---

## 1. Estructura Actual de Carpetas y Responsabilidad de Módulos

El backend está desarrollado sobre **NestJS 10** y **TypeORM 0.3**, con base de datos **PostgreSQL**. A continuación se detalla la organización de carpetas y el estado estructural de cada módulo:

| Módulo | Ruta | Archivos actuales | Responsabilidad | Estado Arquitectónico |
| :--- | :--- | :--- | :--- | :--- |
| **Auth** | `src/auth/` | `auth.module.ts`, `auth.controller.ts`, `auth.service.ts`, `dto/auth.dto.ts`, `guards/`, `strategies/`, `decorators/` | Autenticación JWT, registro de usuarios, perfil, recuperación y restablecimiento de contraseña. | Módulo estructurado con separación de capas, pero aloja guards y decoradores globales que deberían ser transversales (`common/`). |
| **Usuarios** | `src/usuarios/` | `usuarios.module.ts` (monolítico) | CRUD y búsqueda de usuarios administradores y asistentes legales. | **Monolítico:** DTOs, Controlador, Servicio y Módulo residen en un único archivo de 213 líneas. |
| **Clientes** | `src/clientes/` | `clientes.module.ts`, `clientes.controller.ts`, `clientes.service.ts`, `dto/cliente.dto.ts` | Gestión de clientes registrados desde panel web o importados de plataformas de mensajería (Telegram/WhatsApp). | Estructura modular estándar (controlador, servicio, DTOs separados). |
| **Abogados** | `src/abogados/` | `abogados.module.ts`, `abogados.controller.ts`, `abogados.service.ts`, `dto/abogado.dto.ts` | Catálogo de abogados, especialidades, asignación a oficinas y configuración de notificaciones (Telegram/WhatsApp). | Estructura modular estándar. |
| **Citas** | `src/citas/` | `citas.module.ts`, `citas.controller.ts`, `citas.service.ts`, `dto/cita.dto.ts` | Núcleo del negocio: agendamiento de citas, validación de disponibilidad y fines de semana, cálculo de horarios sugeridos, integración con n8n/chatbot, notificaciones y cancelaciones. | **Sobrecargado:** `citas.service.ts` supera 950 líneas y asume más de 6 responsabilidades distintas. `citas.controller.ts` contiene lógica de negocio y llamadas de red directas. |
| **Oficinas** | `src/oficinas/` | `oficinas.module.ts`, `oficinas.service.ts` | Catálogo de sedes físicas del bufete. | **Inconsistente:** `OficinasController` está embebido dentro de `oficinas.module.ts`, y los DTOs están dentro de `oficinas.service.ts`. |
| **Áreas Derecho** | `src/areas-derecho/` | `areas-derecho.module.ts` (monolítico) | Catálogo de ramas del derecho (Civil, Penal, Laboral, etc.). | **Monolítico:** Todo en un archivo de 142 líneas. |
| **Tipos Caso** | `src/tipos-caso/` | `tipos-caso.module.ts` (monolítico) | Subcategorías de casos asociadas a un área de derecho. | **Monolítico:** Todo en un archivo de 153 líneas. |
| **Tipos Cita** | `src/tipos-cita/` | `tipos-cita.module.ts` (monolítico) | Modalidades de atención (Presencial, Virtual, etc.) y duraciones estimadas. | **Monolítico:** Todo en un archivo de 142 líneas. |
| **Reportes** | `src/reportes/` | `reportes.module.ts` (monolítico) | Métricas y estadísticas mensuales (casos más solicitados, abogados con más citas, citas por estado, origen y urgencia). | **Monolítico:** Servicio, controlador y módulo en un solo archivo de 171 líneas. Sin DTOs tipados. |
| **Entities** | `src/entities/` | 10 archivos `.entity.ts` + `index.ts` | Definición centralizada de modelos TypeORM: `Abogado`, `AreaDerecho`, `Cita`, `Cliente`, `Notificacion`, `Oficina`, `TipoCaso`, `TipoCita`, `Usuario`. | Entidades centralizadas en la raíz de `src/`, desacopladas de sus respectivos módulos funcionales. |
| **Config** | `src/config/` | `database.config.ts` | Configuración de conexión a PostgreSQL mediante `TypeOrmModuleOptions`. | Configuración mínima sin esquema de validación de variables de entorno. |

---

## 2. Código Muerto o Sin Uso

### 2.1 Dependencias del `package.json` sin uso en el proyecto
1. **`uuid` (^9.0.1):** No se importa en ningún archivo TypeScript de `src/` ni en los scripts de la raíz. TypeORM gestiona los identificadores primarios con el tipo de columna `'uuid'`, y las queries directas en SQL invocan `gen_random_uuid()` nativo de PostgreSQL.
2. **`passport-local` (^1.0.0) y `@types/passport-local` (^1.0.38):** Están instalados pero no existe ninguna estrategia `LocalStrategy` implementada en el proyecto; la autenticación se realiza mediante login directo en `AuthService` y validación de tokens vía `JwtStrategy` (`passport-jwt`).
3. **`supertest` (^6.3.3) y `@types/supertest` (^2.0.12):** Herramientas para testing de integración end-to-end, pero actualmente el proyecto no cuenta con suite de pruebas e2e ni unitarias en `test/` o `src/`.

### 2.2 DTOs, métodos y código muerto identificado
1. **DTOs huérfanos en `src/citas/dto/cita.dto.ts`:**
   - `VerificarClienteAgenteDto`: Definido con validaciones de class-validator, pero en `CitasController.verificarClienteAgente` se utilizó un tipo anónimo en línea: `@Body() dto: { user_id_plataforma: string; plataforma: string }`.
   - `CrearCitaAgenteDto`: Definido con validaciones estrictas, pero ignorado en `CitasController.crearCitaDesdeAgente`, el cual usa un objeto inline sin pasar por la validación de class-validator.
   - `ConsultarDisponibilidadDto`: Mismo caso en `CitasController.consultarDisponibilidad`.
2. **Método huérfano `cancelarCitasPendientesVencidas()` en `src/citas/citas.service.ts`:**
   - Función completa con lógica SQL para cancelar citas cuya fecha u hora ya pasó, pero **no está expuesta en ningún endpoint** ni conectada a ningún cron job o `ScheduleModule`.
3. **Método `validateUser()` en `src/auth/auth.service.ts`:**
   - Residuo típico de autenticación con `passport-local` que no es invocado desde ningún punto del código.
4. **Endpoint `POST /auth/logout`:**
   - Solo devuelve `{ message: 'Logout exitoso' }`. No ejecuta invalidación en Redis, revocación de tokens ni lista negra en base de datos.
5. **Entidad `Notificacion` (`src/entities/notificacion.entity.ts`):**
   - Existe la tabla y la entidad con relación `@OneToMany` en `Cita`, pero ningún servicio lee ni escribe en este repositorio; las notificaciones a Telegram y n8n se envían al vuelo por HTTP sin persistir en la tabla `notificaciones`.

---

## 3. Duplicación de Lógica entre Módulos

1. **Creación y Hasheo de Usuarios:**
   - `AuthService.register()` y `UsuariosService.create()` duplican la verificación de email existente y el hasheo con `await bcrypt.hash(password, 10)`. Además, introducen una discrepancia de negocio: `UsuariosService` prohíbe crear usuarios con rol `'admin'` arrojando `ForbiddenException`, mientras que `AuthService` sí lo permite si el invocador es administrador.
2. **Parseo manual de filtros booleanos en Query Params:**
   - La línea `const activoBool = activo === 'true' ? true : activo === 'false' ? false : undefined;` se encuentra duplicada textualmente en 6 controladores: `AbogadosController`, `OficinasController`, `AreasDerechoController`, `TiposCasoController`, `TiposCitaController` y `UsuariosController`.
3. **Horarios de atención repetidos:**
   - La lista fija `['08:00', '09:00', '10:00', '11:00', '14:00', '15:00', '16:00']` está duplicada como array hardcodeado en 4 métodos de `citas.service.ts`: `consultarDisponibilidadReal`, `validarHorarioLaboral`, `obtenerHorariosDisponibles` y `buscarSiguienteHorarioDisponible`.
4. **Tratamiento de fechas y horas:**
   - Lógica manual repetida para extraer horas en formato `HH:MM` (`hora.toString().substring(0, 5)`) y formatear fechas `YYYY-MM-DD` mediante `.toISOString().split('T')[0]` dispersa entre `citas.service.ts` y `citas.controller.ts`.

---

## 4. Violaciones de Clean Code y Principios SOLID

### 4.1 Single Responsibility Principle (SRP)
- **`CitasService` (~957 líneas):** Asume simultáneamente:
  1. CRUD de citas en base de datos.
  2. Búsqueda y auto-creación/actualización en caliente de entidades `Cliente`.
  3. Algoritmo de cálculo de disponibilidad de abogados y salto de fines de semana.
  4. Generación predictiva de horarios sugeridos a 15 y 30 días.
  5. Envío de mensajes externos por la API HTTP de Telegram (`api.telegram.org`).
  6. Invocación de queries SQL directas sobre tablas externas (`areas_derecho`, `tipos_caso`, `tipos_cita`, `oficinas`).
  7. Cancelación en lote de citas vencidas.
- **`CitasController`:**
  - En `getCitasProximasHora()` realiza cálculo de fechas, comparación temporal y filtrado de citas en memoria directamente en el controlador.
  - En `notificarCambioEstado()` construye la carga útil y realiza la llamada de red `fetch(webhookUrl, ...)` directamente en el controlador.

### 4.2 Inversión de Dependencias (DIP) y Acoplamiento
- Uso de `fetch` global nativo tanto en `CitasService` (notificación de Telegram) como en `CitasController` (webhook n8n) sin encapsulación en un servicio cliente HTTP reutilizable y configurable.

### 4.3 Uso indiscriminado de `any`
- Identificados más de 30 usos de `any`, entre ellos:
  - Parámetros de contexto: `@CurrentUser() user: any` en `AuthController` y `CitasController`.
  - Respuestas de controladores: `Promise<any>` en todos los endpoints de agente n8n (`verificarClienteAgente`, `crearCitaDesdeAgente`, `consultarDisponibilidad`, etc.) y en todos los métodos de `ReportesController`.
  - Cláusulas de consulta: `const where: any = {}` en `AbogadosService`, `OficinasService`, `TiposCasoService`, `TiposCitaService`, `UsuariosService`.
  - Capturas de excepciones: `(error as any).message`.

### 4.4 Strings y Números Mágicos
- Cálculo de compensación horaria de Bolivia `ahoraUTC.getTime() - 4 * 60 * 60 * 1000` (valor mágico `-4` horas).
- Ventana de anticipación de 60 días (`60 * 24 * 60 * 60 * 1000`) y 2 horas (`2 * 60 * 60 * 1000`).
- Roles de usuario (`'admin'`, `'asistente_legal'`), estados de cita (`'pendiente'`, `'confirmada'`, `'completada'`, `'cancelada'`, `'no_asistio'`), orígenes (`'chatbot'`, `'panel_web'`, `'presencial'`), urgencias (`'alta'`, `'media'`, `'baja'`) escritos directamente como cadenas literales en lugar de enums o constantes centralizadas.

### 4.5 Logging vs `console.log`
- Existen **37 llamadas a `console.log` y `console.error`** en código de producción (`src/main.ts`, `src/auth/auth.service.ts`, `src/citas/citas.controller.ts`, `src/citas/citas.service.ts`). Ninguna de ellas utiliza el `Logger` nativo de NestJS.

### 4.6 Manejo de errores inconsistente
- En `CitasController`, los endpoints consumidos por el agente (`agente/*`) capturan errores con bloques `try/catch` y devuelven HTTP 200/201 con payload `{ error: message, success: false }` o `{ existe: false }`, en lugar de dejar que las excepciones fluyan uniformemente o se gestionen a través de un `HttpExceptionFilter` global.

### 4.7 Inyección redundante de Guards
- `AppModule` ya tiene registrados `JwtAuthGuard` y `RolesGuard` como providers globales mediante el token `APP_GUARD`. Sin embargo, múltiples controladores vuelven a declarar `@UseGuards(JwtAuthGuard, RolesGuard)` a nivel de clase o de método individual, provocando ejecuciones dobles de los guards.

---

## 5. Scripts Sueltos de la Raíz

En la raíz del proyecto existen 6 scripts JavaScript con conexión directa a base de datos mediante la librería `pg`:

| Script | Funcionalidad | Utilidad Actual | Recomendación |
| :--- | :--- | :--- | :--- |
| `check_weekends.js` | Conecta a Postgres y reporta citas agendadas en día sábado o domingo (`EXTRACT(dow FROM fecha) IN (0, 6)`). | **Útil:** Permite auditar la integridad de citas existentes en la base de datos de producción. | **Mover a `scripts/`**. |
| `check_weekends_debug.js` | Similar a `check_weekends.js`, pero solo imprime 5 filas en bruto (`LIMIT 5`). | **Redundante:** Código de depuración puntual que replica la consulta de `check_weekends.js`. | **Proponer eliminación** tras confirmación del usuario. |
| `shift_weekends.js` | Ejecuta un `UPDATE citas` en lote que traslada citas de sábado (+2 días) y domingo (+1 día) al lunes siguiente. | **Útil:** Script de corrección operativa para limpiar citas mal agendadas. | **Mover a `scripts/`**. |
| `test_shift.js` | Modo de prueba / simulación de `shift_weekends.js` que verifica de antemano si el traslado al lunes causaría colisión de horarios con citas activas. | **Muy útil:** Previene conflictos antes de correr `shift_weekends.js`. | **Mover a `scripts/`**. |
| `ejecutar_datos_prueba.js` | Intenta leer un archivo SQL en una ruta relativa externa (`../../genesis_base_Datos/04_datos_prueba_30_citas.sql`) y ejecutarlo. | **Riesgoso y descontextualizado:** Depende de una ruta fuera del repositorio que no existe en todos los entornos. | **Proponer eliminación o reubicar SQL a `database/seeds`**. |
| `generar_hash.js` | Toma un argumento de terminal (o `'123456'` por defecto) y genera un hash con `bcrypt.hash(password, 10)` para inserts manuales. | **Útil:** Asistencia operativa para el administrador. | **Mover a `scripts/`**. |

---

## 6. Archivos No Versionables y Estado de `.gitignore` y Herramientas

1. **Archivo versionado indebidamente:**
   - `tsconfig.tsbuildinfo` (252 KB): Se encuentra rastreado actualmente en Git (`git ls-files`). Es un archivo binario de compilación incremental que debe retirarse del índice de Git sin borrarlo localmente (`git rm --cached tsconfig.tsbuildinfo`).
2. **Carencias en `.gitignore`:**
   - Falta excluir `tsconfig.tsbuildinfo` y `*.tsbuildinfo`.
   - Regla para `.env` solo cubre 4 nombres exactos; debe generalizarse con `.env*` (preservando `!.env.example`).
   - Regla `/dist` debe reemplazarse por `dist/` para cubrir cualquier subcarpeta.
   - Falta regla para `.eslintcache`.
3. **Falta de configuración de ESLint:**
   - Al ejecutar `npm run lint`, el comando falla con error de salida 1: `ESLint couldn't find a configuration file`. Falta el archivo `.eslintrc.js` en la raíz del repositorio.

---

## 7. Configuración y Variables de Entorno

Al comparar el código activo contra `.env.example`:

| Variable | Declarada en `.env.example` | Uso Real en el Código | Observaciones y Riesgos |
| :--- | :--- | :--- | :--- |
| `DB_HOST` | Sí | `src/config/database.config.ts` | Correcto. |
| `DB_PORT` | Sí | `src/config/database.config.ts` | Leído sin parseo explícito a entero. |
| `DB_USERNAME` | Sí | `src/config/database.config.ts` | Correcto. |
| `DB_PASSWORD` | Sí | `src/config/database.config.ts` | Correcto. |
| `DB_DATABASE` | Sí | `src/config/database.config.ts` | Correcto. |
| `JWT_SECRET` | Sí | `src/auth/auth.module.ts`, `jwt.strategy.ts` | Correcto. |
| `JWT_EXPIRES_IN` | Sí | `src/auth/auth.module.ts` | Correcto (fallback a `'24h'`). |
| `PORT` | Sí | `src/main.ts` | Correcto (fallback a `3000`). |
| `NODE_ENV` | Sí | `src/main.ts`, `database.config.ts` | Correcto. |
| `CORS_ORIGIN` | Sí (`http://localhost:4200`) | **NO SE USA** | En `src/main.ts`, los orígenes están **hardcodeados** como `['http://localhost:4200', 'http://localhost:4201']`. La variable `.env` es ignorada por completo. |
| `N8N_WEBHOOK_SECRET` | Sí | **NO SE USA** | La variable está presente en `.env.example`, pero no existe ningún guard ni verificación en los endpoints de agente para validar este secreto. |
| `TELEGRAM_BOT_TOKEN` | **NO DECLARADA** | `src/citas/citas.service.ts` (línea 898) | Variable de entorno utilizada en producción para notificaciones pero **ausente en `.env.example`**. |
| `N8N_WEBHOOK_NOTIFICACIONES`| **NO DECLARADA** | `src/citas/citas.controller.ts` (línea 341) | Utilizada con fallback a `'http://localhost:5678/webhook/notificar-cambio-estado'`, pero no documentada en `.env.example`. |

*Nota adicional:* No existe validación de configuración al arranque (por ejemplo con `class-validator` o `joi` en `ConfigModule.forRoot`), por lo que si falta una variable crítica como `DB_HOST` o `JWT_SECRET`, la aplicación arranca con valores `undefined` y falla en peticiones posteriores.

---

## 8. Seguridad y Riesgos Detectados

1. **Riesgo Crítico de Rendimiento / DoS en `AuthService.restablecerContrasena()`:**
   - Para verificar el token de reseteo, el servicio ejecuta:
     ```typescript
     const usuarios = await this.usuarioRepository.find({ where: { activo: true } });
     for (const usuario of usuarios) {
       await bcrypt.compare(token, usuario.resetPasswordToken);
     }
     ```
     Carga a todos los usuarios en memoria y ejecuta `bcrypt.compare` secuencialmente en un bucle. Dado que bcrypt es computacionalmente pesado por diseño, con decenas o cientos de usuarios este endpoint bloqueará el event loop de Node.js.
2. **Sobrecarga de Base de Datos en `JwtStrategy.validate()`:**
   - En cada petición autenticada (cualquier `GET`, `POST`, `PUT`), el guard ejecuta:
     ```typescript
     await this.usuarioRepository.update(id, { ultimoAcceso: new Date() });
     ```
     Realizar un `UPDATE` de escritura en la base de datos por cada simple consulta de lectura `GET` degrada severamente el rendimiento y genera contención de bloqueos innecesaria.
3. **Exposición pública de endpoints sensibles:**
   - `GET /api/citas/proximas-hora` está anotado como `@Public()`, permitiendo a cualquier actor no autenticado consultar citas próximas, horarios y nombres de clientes.
   - `POST /api/citas/notificar-cambio-estado` y `PATCH /api/citas/:id/recordatorio-enviado` están marcados como `@Public()` sin ninguna validación de token ni de `N8N_WEBHOOK_SECRET`.
4. **Vulnerabilidad potencial en `RolesGuard`:**
   - Si una ruta marcada como `@Public()` tuviera además el decorador `@Roles()`, `context.switchToHttp().getRequest().user` sería `undefined`, provocando una excepción no controlada `TypeError: Cannot read properties of undefined (reading 'rol')`.
5. **Logs de información sensible:**
   - En `AuthService.recuperarContrasena()`, el token generado se imprime completo en los logs de la consola (`console.log('Token: ...')`). Si los logs son indexados o accesibles en entornos compartidos, vulnera el flujo de recuperación de cuentas.

---

## 9. Plan de Refactorización Propuesto (Ordenado de Menor a Mayor Riesgo)

Todos los cambios planteados están diseñados para respetar **estrictamente el contrato público existente** (rutas, verbos, parámetros, DTOs y respuestas idénticas).

```
[Riesgo Mínimo] Catálogos Simples  --->  [Riesgo Bajo] Clientes/Abogados/Usuarios  --->  [Riesgo Medio] Auth & Common  --->  [Riesgo Alto] Citas & Reportes
```

### Detalle por Módulos y Estimación de Cambios

| Prioridad / Módulo | Nivel de Riesgo | Archivos a Modificar / Crear | Estimación de Cambios |
| :--- | :--- | :--- | :--- |
| **Paso 1: Módulos de Catálogo**<br>• `oficinas`<br>• `areas-derecho`<br>• `tipos-caso`<br>• `tipos-cita` | **Muy Bajo** | Separar cada uno en la estructura estándar:<br>- `<modulo>.controller.ts`<br>- `<modulo>.service.ts`<br>- `dto/<modulo>.dto.ts`<br>- `<modulo>.module.ts`<br>Mover entidades de `src/entities/` a `src/modules/<modulo>/entities/`. | Extracción limpia de archivos sin tocar lógica. Retirar `@UseGuards(RolesGuard)` redundantes y normalizar conversión de query booleano. |
| **Paso 2: Config y Common**<br>• `config`<br>• `common/` | **Bajo** | - Mover `JwtAuthGuard`, `RolesGuard`, `@CurrentUser`, `@Public`, `@Roles` de `src/auth/` a `src/common/`.<br>- Crear esquema de validación de variables de entorno para `ConfigModule`.<br>- Normalizar `CORS_ORIGIN` en `main.ts` para que lea la variable de entorno manteniendo los orígenes `http://localhost:4200` y `http://localhost:4201`.<br>- Crear filtro global de excepciones para homogeneizar errores sin alterar payloads. | Centralización de utilidades transversales. Cero impacto en el contrato de API. |
| **Paso 3: Clientes y Abogados**<br>• `clientes`<br>• `abogados` | **Bajo** | - Mover a estructura estándar bajo `src/modules/`.<br>- Mover sus entidades a sus respectivas carpetas.<br>- Agregar tipado estricto a las cláusulas `where` y remover `any`.<br>- Añadir decoradores Swagger faltantes. | Riesgo bajo de regresión; lógica CRUD directa. |
| **Paso 4: Usuarios**<br>• `usuarios` | **Medio-Bajo** | - Descomponer `usuarios.module.ts` en controlador, servicio y DTOs.<br>- Mover entidad `Usuario` a su carpeta.<br>- Unificar lógica de hasheo con helper reutilizable. | Requiere verificar que el método de creación mantenga la restricción de rol administrador sin afectar `AuthService`. |
| **Paso 5: Auth**<br>• `auth` | **Medio** | - Desacoplar guardas y decoradores a `common/`.<br>- Eliminar el bucle de búsqueda en memoria con bcrypt en `restablecerContrasena` (buscar usuario directamente por token hasheado de forma segura).<br>- Reemplazar `console.log` por `Logger`.<br>- Remover dependencias no utilizadas (`passport-local`). | Requiere pruebas exhaustivas de emisión y validación de tokens JWT. |
| **Paso 6: Citas**<br>• `citas` | **Alto** | - Descomponer `CitasService` en servicios especializados de apoyo:<br>  * `CitasAvailabilityService` (lógica de disponibilidad, horarios laborales, exclusión de fines de semana y horarios sugeridos).<br>  * `CitasNotificationService` (despacho de notificaciones a Telegram y n8n).<br>  * `CitasService` (orquestación y persistencia).<br>- Reemplazar tipos inline del controlador por los DTOs ya definidos (`VerificarClienteAgenteDto`, `CrearCitaAgenteDto`, `ConsultarDisponibilidadDto`).<br>- Mover lógica de fechas de `getCitasProximasHora` del controlador al servicio.<br>- Mover llamada de webhook `fetch` de `notificarCambioEstado` al servicio. | Es el módulo central del sistema y el que consume n8n. Cada endpoint debe verificarse rigurosamente contra el contrato. |
| **Paso 7: Reportes**<br>• `reportes` | **Medio** | - Descomponer `reportes.module.ts` en controlador, servicio y DTOs (`dto/reporte-filtro.dto.ts`).<br>- Reemplazar `parseInt` manual en controlador por `ValidationPipe` con conversión implícita.<br>- Tipar los retornos eliminando `Promise<any[]>`. | Módulo de solo lectura. Sin riesgo de corrupción de datos. |

---

## 10. Conclusión de la Auditoría

El backend cuenta con una base funcional completa y lógica de negocio especializada (en particular la regla de exclusión de fines de semana y el agendamiento del agente). Sin embargo, presenta desorganización de código (módulos monolíticos de un solo archivo), acoplamiento excesivo en `citas`, dependencias sin uso en `package.json`, configuraciones desatendidas (CORS y ESLint) y ausencia de un entorno de pruebas automatizadas.

El plan presentado aborda cada una de estas deudas técnicas de forma incremental, asegurando en cada paso la estabilidad total y la estricta compatibilidad con las integraciones existentes.
