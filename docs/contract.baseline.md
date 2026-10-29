# CONTRATO BASELINE DE LA API (docs/contract.baseline.md)
**Sistema de Gestión de Citas - Bufete Genesis Integrales**
**Versión de Referencia:** Código Original v1 (NestJS 10 / TypeORM 0.3)
**Fecha:** Octubre 2026 | **Rama:** `mejoras`

> Este documento define la **línea base inmutable** de la API. Cualquier cambio en rutas, métodos HTTP, parámetros, estructuras de payload (DTOs), códigos de estado o formato de respuestas debe validarse contra este documento y contra `docs/openapi.baseline.json`.

---

## 1. Endpoints Consumidos por el Frontend Angular (`frontend_bufete`)

Los siguientes endpoints son invocados activamente por la aplicación cliente Angular (`C:\Users\Pedro\bufete\frontend_bufete\src\app`).
**REGLA:** Su contrato público (ruta, método, parámetros, códigos HTTP y forma de respuesta) **NO PUEDE MODIFICARSE**.

---

### 1.1 Módulo: Auth

#### `POST /api/auth/login`
- **Uso Frontend:** `AuthService.login(credentials)` en `auth.service.ts:25`.
- **Autenticación:** Pública (`@Public()`).
- **Headers:** `Content-Type: application/json`.
- **Body Request (`LoginDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `email` | `string` | `@IsEmail()`, `@IsNotEmpty()` | Sí |
  | `password` | `string` | `@IsString()`, `@IsNotEmpty()`, `@MinLength(6)` | Sí |
- **Respuesta Exitosa:** `200 OK`
  ```json
  {
    "access_token": "string (JWT)",
    "user": {
      "id": "uuid",
      "nombreCompleto": "string",
      "email": "string",
      "rol": "admin | asistente_legal"
    }
  }
  ```
- **Respuestas de Error:**
  - `401 Unauthorized`:
    ```json
    { "statusCode": 401, "message": "Credenciales inválidas" }
    ```
    ```json
    { "statusCode": 401, "message": "Usuario inactivo" }
    ```
  - `400 Bad Request`: Errores de validación de class-validator (`email` no válido o `password` corto).

---

#### `POST /api/auth/recuperar-contrasena`
- **Uso Frontend:** `AuthService.recuperarContrasena(email)` en `auth.service.ts:53`.
- **Autenticación:** Pública (`@Public()`).
- **Body Request (`RecuperarContrasenaDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `email` | `string` | `@IsEmail()`, `@IsNotEmpty()` | Sí |
- **Respuesta Exitosa:** `200 OK`
  ```json
  {
    "message": "Si el correo existe, recibirás instrucciones para restablecer tu contraseña"
  }
  ```
- **Respuestas de Error:**
  - `400 Bad Request`: Si el email no cumple el formato.

---

#### `POST /api/auth/restablecer-contrasena`
- **Uso Frontend:** `AuthService.restablecerContrasena(token, nuevaContrasena)` en `auth.service.ts:68`.
- **Autenticación:** Pública (`@Public()`).
- **Body Request (`RestablecerContrasenaDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `token` | `string` | `@IsString()`, `@IsNotEmpty()` | Sí |
  | `nuevaContrasena` | `string` | `@IsString()`, `@IsNotEmpty()`, `@MinLength(6)` | Sí |
- **Respuesta Exitosa:** `200 OK`
  ```json
  {
    "message": "Contraseña restablecida exitosamente"
  }
  ```
- **Respuestas de Error:**
  - `400 Bad Request`:
    ```json
    { "statusCode": 400, "message": "Token inválido o expirado" }
    ```

---

#### `POST /api/auth/register`
- **Uso Frontend:** `AuthService.registrarUsuario(userData)` en `auth.service.ts:86`.
- **Autenticación:** Requiere Token JWT (`Bearer <token>`).
- **Roles:** `'admin'`.
- **Body Request (`RegisterDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `nombreCompleto` | `string` | `@IsString()`, `@IsNotEmpty()` | Sí |
  | `email` | `string` | `@IsEmail()`, `@IsNotEmpty()` | Sí |
  | `password` | `string` | `@IsString()`, `@IsNotEmpty()`, `@MinLength(6)` | Sí |
  | `rol` | `string` | `@IsEnum(['admin', 'asistente_legal'])`, `@IsOptional()` | No (default: `'asistente_legal'`) |
  | `activo` | `boolean` | `@IsBoolean()`, `@IsOptional()` | No (default: `true`) |
- **Respuesta Exitosa:** `201 Created`
  ```json
  {
    "message": "Usuario registrado exitosamente",
    "usuario": {
      "id": "uuid",
      "nombreCompleto": "string",
      "email": "string",
      "rol": "admin | asistente_legal",
      "activo": true,
      "createdAt": "date-time",
      "updatedAt": "date-time"
    }
  }
  ```
- **Respuestas de Error:**
  - `401 Unauthorized`: Token inválido o ausente.
  - `403 Forbidden`: No es rol admin.
  - `409 Conflict`:
    ```json
    { "statusCode": 409, "message": "El email ya está registrado" }
    ```

---

### 1.2 Módulo: Usuarios

#### `GET /api/usuarios`
- **Uso Frontend:** `UsuariosService.getUsuarios()` en `usuarios.service.ts:34`.
- **Autenticación:** Requiere Token JWT (`Bearer <token>`).
- **Roles:** `'admin'`.
- **Query Params:**
  - `activo` (`string` opcional: `'true'` | `'false'`)
  - `busqueda` (`string` opcional)
- **Respuesta Exitosa:** `200 OK`
  ```json
  [
    {
      "id": "uuid",
      "nombreCompleto": "string",
      "email": "string",
      "rol": "admin | asistente_legal",
      "activo": true,
      "ultimoAcceso": "date-time | null",
      "createdAt": "date-time"
    }
  ]
  ```

#### `GET /api/usuarios/:id`
- **Uso Frontend:** `UsuariosService.getUsuario(id)` en `usuarios.service.ts:38`.
- **Autenticación:** Requiere Token JWT. Roles: `'admin'`.
- **Respuesta Exitosa:** `200 OK` (Objeto usuario igual al listado).
- **Respuestas de Error:** `404 Not Found` (`"Usuario con ID ... no encontrado"`).

#### `POST /api/usuarios`
- **Uso Frontend:** `UsuariosService.crearUsuario(usuario)` en `usuarios.service.ts:42`.
- **Autenticación:** Requiere Token JWT. Roles: `'admin'`.
- **Body Request (`CreateUsuarioDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `nombreCompleto` | `string` | `@IsString()`, `@IsNotEmpty()`, `@MaxLength(255)` | Sí |
  | `email` | `string` | `@IsEmail()`, `@IsNotEmpty()` | Sí |
  | `password` | `string` | `@IsString()`, `@IsNotEmpty()`, `@MinLength(6)` | Sí |
  | `rol` | `string` | `@IsEnum(['admin', 'asistente_legal'])`, `@IsOptional()` | No |
  | `activo` | `boolean` | `@IsBoolean()`, `@IsOptional()` | No |
- **Respuesta Exitosa:** `201 Created` (Entidad Usuario creada).
- **Respuestas de Error:**
  - `403 Forbidden`: Si `rol === 'admin'` (`"No se puede crear un usuario con rol Administrador"`).
  - `409 Conflict`: `"El email ya está registrado"`.

#### `PUT /api/usuarios/:id`
- **Uso Frontend:** `UsuariosService.actualizarUsuario(id, usuario)` y `AuthService.actualizarPerfil(userId, userData)`.
- **Autenticación:** Requiere Token JWT. Roles: `'admin'`.
- **Body Request (`UpdateUsuarioDto`):** Campos opcionales `nombreCompleto`, `email`, `password`, `rol`, `activo`.
- **Respuesta Exitosa:** `200 OK` (Entidad Usuario actualizada).
- **Respuestas de Error:** `404 Not Found`, `409 Conflict` (si el nuevo email ya existe en otro usuario).

#### `DELETE /api/usuarios/:id`
- **Uso Frontend:** `UsuariosService.eliminarUsuario(id)` en `usuarios.service.ts:50`.
- **Autenticación:** Requiere Token JWT. Roles: `'admin'`.
- **Respuesta Exitosa:** `200 OK`
  ```json
  { "message": "Usuario eliminado exitosamente" }
  ```

---

### 1.3 Módulo: Clientes

#### `GET /api/clientes`
- **Uso Frontend:** `ClientesService.getClientes(busqueda)` en `clientes.service.ts:52`.
- **Autenticación:** Requiere Token JWT.
- **Query Params:** `busqueda` (`string` opcional).
- **Respuesta Exitosa:** `200 OK`
  ```json
  [
    {
      "id": "uuid",
      "nombreCompleto": "string",
      "telefono": "string | null",
      "email": "string | null",
      "plataforma": "telegram | whatsapp | panel_web | null",
      "userIdPlataforma": "string | null",
      "createdAt": "date-time",
      "updatedAt": "date-time"
    }
  ]
  ```

#### `GET /api/clientes/:id`
- **Uso Frontend:** `ClientesService.getCliente(id)` en `clientes.service.ts:58`.
- **Respuesta Exitosa:** `200 OK` (Incluye relación `citas: Cita[]`).
- **Respuestas de Error:** `404 Not Found` (`"Cliente con ID ... no encontrado"`).

#### `POST /api/clientes`
- **Uso Frontend:** `ClientesService.crearCliente(cliente)` en `clientes.service.ts:64`.
- **Body Request (`CreateClienteDto`):** `nombreCompleto` (req), `telefono` (opt), `email` (opt), `plataforma` (opt: `telegram|whatsapp|panel_web`), `userIdPlataforma` (opt).
- **Respuesta Exitosa:** `201 Created` (Entidad Cliente).

#### `PUT /api/clientes/:id`
- **Uso Frontend:** `ClientesService.actualizarCliente(id, cliente)` en `clientes.service.ts:70`.
- **Body Request (`UpdateClienteDto`):** Campos opcionales.
- **Respuesta Exitosa:** `200 OK`.

#### `DELETE /api/clientes/:id`
- **Uso Frontend:** `ClientesService.eliminarCliente(id)` en `clientes.service.ts:76`.
- **Respuesta Exitosa:** `200 OK` (`{ "message": "Cliente eliminado exitosamente" }`).

---

### 1.4 Módulo: Abogados

#### `GET /api/abogados`
- **Uso Frontend:** `AbogadosService.getAbogados()` en `abogados.service.ts:27`.
- **Autenticación:** Requiere Token JWT.
- **Query Params:** `activo` (`string` opcional), `busqueda` (`string` opcional).
- **Respuesta Exitosa:** `200 OK` (Array de entidades `Abogado`, con relación `oficina`).

#### `GET /api/abogados/:id`
- **Uso Frontend:** `AbogadosService.getAbogado(id)` en `abogados.service.ts:36`.
- **Respuesta Exitosa:** `200 OK` (Incluye relaciones `oficina` y `citas`).

---

### 1.5 Módulo: Oficinas, Áreas de Derecho y Tipos de Caso

#### `GET /api/oficinas`
- **Uso Frontend:** `OficinasService.getOficinas()` en `oficinas.service.ts:24`.
- **Autenticación:** Requiere Token JWT.
- **Respuesta Exitosa:** `200 OK` (Array de `Oficina`).

#### `GET /api/oficinas/:id`
- **Uso Frontend:** `OficinasService.getOficina(id)` en `oficinas.service.ts:28`.
- **Respuesta Exitosa:** `200 OK`.

#### `GET /api/areas-derecho`
- **Uso Frontend:** `cita-form.component.ts:83`.
- **Autenticación:** Requiere Token JWT.
- **Respuesta Exitosa:** `200 OK` (Array de `AreaDerecho`).

#### `GET /api/tipos-caso`
- **Uso Frontend:** `cita-form.component.ts:84`.
- **Autenticación:** Requiere Token JWT.
- **Query Params:** `areaDerechoId` (opt), `activo` (opt).
- **Respuesta Exitosa:** `200 OK` (Array de `TipoCaso` con relación `areaDerecho`).

---

### 1.6 Módulo: Citas (Consumidos por Frontend)

#### `GET /api/citas`
- **Uso Frontend:** `CitasService.getCitas(filtros)` en `citas.service.ts:134`.
- **Autenticación:** Requiere Token JWT.
- **Query Params (`FilterCitasDto`):**
  - `fechaInicio` (`YYYY-MM-DD` opcional)
  - `fechaFin` (`YYYY-MM-DD` opcional)
  - `estado` (`pendiente | confirmada | completada | cancelada | no_asistio` opcional)
  - `abogadoId` (`uuid` opcional)
  - `clienteId` (`uuid` opcional)
  - `busqueda` (`string` opcional)
  - `origen` (`chatbot | panel_web | presencial` opcional)
  - `urgencia` (`alta | media | baja` opcional)
- **Respuesta Exitosa:** `200 OK`
  ```json
  [
    {
      "id": "uuid",
      "clienteId": "uuid",
      "abogadoId": "uuid",
      "areaDerechoId": "uuid",
      "tipoCasoId": "uuid | null",
      "tipoCitaId": "uuid | null",
      "oficinaId": "uuid | null",
      "fecha": "YYYY-MM-DD",
      "hora": "HH:MM:SS",
      "descripcion": "string | null",
      "notasAdicionales": "string | null",
      "estado": "pendiente | confirmada | completada | cancelada | no_asistio",
      "urgencia": "alta | media | baja",
      "origen": "chatbot | panel_web | presencial",
      "telefonoContacto": "string | null",
      "recordatorioEnviado": false,
      "fechaRecordatorioEnviado": "date-time | null",
      "creadoPorUsuarioId": "uuid | null",
      "canceladaPorUsuarioId": "uuid | null",
      "motivoCancelacion": "string | null",
      "fechaCancelacion": "date-time | null",
      "createdAt": "date-time",
      "updatedAt": "date-time",
      "cliente": { ... },
      "abogado": { ... },
      "areaDerecho": { ... },
      "tipoCaso": { ... },
      "tipoCita": { ... },
      "oficina": { ... },
      "creadoPorUsuario": { ... }
    }
  ]
  ```

#### `GET /api/citas/:id`
- **Uso Frontend:** `CitasService.getCita(id)` en `citas.service.ts:140`.
- **Respuesta Exitosa:** `200 OK` (Objeto `Cita` completo con relaciones).

#### `POST /api/citas`
- **Uso Frontend:** `CitasService.crearCita(cita)` en `citas.service.ts:154`.
- **Autenticación:** Requiere Token JWT. Inyecta `creadoPorUsuarioId = user.id`.
- **Body Request (`CreateCitaDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `clienteId` | `uuid` | `@IsUUID('4')`, `@IsNotEmpty()` | Sí |
  | `abogadoId` | `uuid` | `@IsUUID('4')`, `@IsNotEmpty()` | Sí |
  | `areaDerechoId` | `uuid` | `@IsUUID('4')`, `@IsNotEmpty()` | Sí |
  | `tipoCasoId` | `uuid` | `@IsUUID('4')`, `@IsNotEmpty()` | Sí |
  | `tipoCitaId` | `uuid` | `@IsUUID('4')`, `@IsOptional()` | No |
  | `oficinaId` | `uuid` | `@IsUUID('4')`, `@IsOptional()` | No |
  | `fecha` | `string` | `@Matches(/^\d{4}-\d{2}-\d{2}$/)`, `@IsNotEmpty()` | Sí |
  | `hora` | `string` | `@Matches(/^([01]\d|2[0-3]):([0-5]\d)$/)`, `@IsNotEmpty()` | Sí |
  | `descripcion`| `string` | `@IsString()`, `@IsOptional()` | No |
  | `notasAdicionales`| `string` | `@IsString()`, `@IsOptional()` | No |
  | `urgencia` | `string` | `@IsEnum(['alta', 'media', 'baja'])`, `@IsOptional()` | No (default: `'media'`) |
  | `origen` | `string` | `@IsEnum(['chatbot', 'panel_web', 'presencial'])` | No (default: `'panel_web'`) |
  | `telefonoContacto` | `string`| `@IsString()`, `@IsOptional()` | No |
- **Respuesta Exitosa:** `201 Created` (Entidad Cita creada con relaciones).
- **Respuestas de Error:**
  - `400 Bad Request`:
    - `"No se puede crear una cita en una fecha pasada"`
    - `"No se puede crear una cita con más de 60 días de anticipación"`
    - `"No se pueden programar citas los fines de semana (sábados o domingos)"`
    - `"El abogado seleccionado no está activo"`
  - `404 Not Found`: `"Cliente no encontrado"`, `"Abogado no encontrado"`.
  - `409 Conflict`: `"Ya existe una cita para este abogado en la fecha y hora especificadas"`.

#### `PUT /api/citas/:id`
- **Uso Frontend:** `CitasService.actualizarCita(id, cita)` en `citas.service.ts:168`.
- **Autenticación:** Requiere Token JWT.
- **Body Request (`UpdateCitaDto`):** Campos opcionales.
- **Respuesta Exitosa:** `200 OK`.
- **Respuestas de Error:** `400 Bad Request` (`"No se puede editar una cita cancelada o completada"`), `409 Conflict` (colisión de horario).

#### `PATCH /api/citas/:id/estado`
- **Uso Frontend:** `CitasService.cambiarEstado(id, nuevoEstado, motivoCancelacion)` en `citas.service.ts:189`.
- **Autenticación:** Requiere Token JWT.
- **Body Request (`UpdateEstadoCitaDto`):**
  | Campo | Tipo | Validaciones | Requerido |
  | :--- | :--- | :--- | :--- |
  | `estado` | `string` | `@IsEnum(['pendiente', 'confirmada', 'completada', 'cancelada', 'no_asistio'])` | Sí |
  | `motivoCancelacion` | `string` | `@IsString()`, `@IsOptional()` | No |
- **Respuesta Exitosa:** `200 OK` (Entidad Cita con estado actualizado y `canceladaPorUsuarioId` asignado si aplica).

#### `DELETE /api/citas/:id`
- **Uso Frontend:** `CitasService.eliminarCita(id)` en `citas.service.ts:174`.
- **Autenticación:** Requiere Token JWT.
- **Comportamiento:** Realiza cancelación lógica (`estado = 'cancelada'`, fecha de cancelación y usuario cancelador).
- **Respuesta Exitosa:** `200 OK` (`{ "message": "Cita cancelada exitosamente" }`).
- **Respuestas de Error:** `400 Bad Request` (`"No se puede cancelar una cita completada"`).

#### `GET /api/citas/cliente/:id`
- **Uso Frontend:** `CitasService.getCitasPorCliente(clienteId)` en `citas.service.ts:207`.
- **Respuesta Exitosa:** `200 OK` (Array de `Cita` ordenado por fecha y hora descendente).

#### `GET /api/citas/abogado/:id`
- **Uso Frontend:** `CitasService.getCitasPorAbogado(abogadoId)` en `citas.service.ts:213`.
- **Respuesta Exitosa:** `200 OK` (Array de `Cita` ordenado por fecha y hora descendente).

#### `POST /api/citas/notificar-cambio-estado`
- **Uso Frontend:** `CitasService.notificarCambioEstado(citaId, estadoAnterior, usuarioNombre)` en `citas.service.ts:226`.
- **Autenticación:** `@Public()` (actualmente).
- **Body Request:**
  ```json
  {
    "citaId": "uuid",
    "estadoAnterior": "string",
    "usuarioNombre": "string"
  }
  ```
- **Respuesta Exitosa:** `201 Created`
  ```json
  {
    "success": true,
    "mensaje": "Notificaciones enviadas",
    "data": { ... }
  }
  ```
- **Respuesta en Caso de Error Externo:** `201 Created`
  ```json
  {
    "success": false,
    "mensaje": "Error al enviar notificaciones",
    "error": "string"
  }
  ```
- **¡AVISO REGLA 2.b!:** Dado que el frontend invoca este endpoint tras cambiar de estado una cita, **NO se le puede exigir `N8N_WEBHOOK_SECRET`** para no romper la aplicación cliente existente.

---

### 1.7 Módulo: Reportes

#### `GET /api/reportes/casos-mas-solicitados`
- **Uso Frontend:** `ReportesService.getCasosMasSolicitados(mes, anio)` en `reportes.service.ts:21`.
- **Autenticación:** Requiere Token JWT.
- **Query Params:** `mes` (opt), `anio` (opt).
- **Respuesta Exitosa:** `200 OK`
  ```json
  [ { "tipoCaso": "string", "total": "number | string" } ]
  ```

#### `GET /api/reportes/abogados-mas-solicitados`
- **Uso Frontend:** `ReportesService.getAbogadosMasSolicitados(mes, anio)` en `reportes.service.ts:28`.
- **Respuesta Exitosa:** `200 OK`
  ```json
  [ { "abogado": "string", "total": "number | string" } ]
  ```

#### `GET /api/reportes/estadisticas-mes`
- **Uso Frontend:** `ReportesService.getEstadisticasMes(mes, anio)` en `reportes.service.ts:35`.
- **Query Params:** `mes` (req/opt fallback actual), `anio` (req/opt fallback actual).
- **Respuesta Exitosa:** `200 OK`
  ```json
  {
    "mes": 10,
    "anio": 2026,
    "totalCitas": 45,
    "citasPorEstado": [ { "estado": "confirmada", "total": "20" } ],
    "citasPorOrigen": [ { "origen": "panel_web", "total": "30" } ],
    "citasPorUrgencia": [ { "urgencia": "media", "total": "25" } ]
  }
  ```

#### `GET /api/reportes/areas-mas-solicitadas`
- **Uso Frontend:** `ReportesService.getAreasMasSolicitadas(mes, anio)` en `reportes.service.ts:42`.
- **Respuesta Exitosa:** `200 OK`
  ```json
  [ { "areaDerecho": "string", "total": "number | string" } ]
  ```

---

## 2. Endpoints de Integraciones / Chatbot / n8n (No Usados por Frontend)

Estos endpoints no son consumidos por el frontend Angular. En la Fase 4 se aislarán en `src/modules/integraciones/` preservando idéntica ruta pública.

| Endpoint | Método | Estado Actual | Protección Indicada | Descripción / Formato de Respuesta |
| :--- | :--- | :--- | :--- | :--- |
| `/api/citas/chatbot` | `POST` | `@Public()` | Mantener público / secreto opcional | Crea cita forzando `origen: 'chatbot'`. Devuelve `201 Created` con la entidad `Cita`. |
| `/api/citas/proximas-hora` | `GET` | `@Public()` | **Proteger con `N8N_WEBHOOK_SECRET`** | Filtra citas confirmadas para las próximas horas sin recordatorio enviado. Devuelve array de citas. |
| `/api/citas/:id/recordatorio-enviado` | `PATCH` | `@Public()` | **Proteger con `N8N_WEBHOOK_SECRET`** | Marca `recordatorioEnviado = true`. Devuelve cita actualizada. |
| `/api/citas/agente/verificar-cliente` | `POST` | `@Public()` | Secreto / Interno | Body: `{ user_id_plataforma, plataforma }`. Devuelve `{ existe, cliente, tiene_citas_previas, total_citas }` o `{ error, existe: false }`. |
| `/api/citas/agente/crear` | `POST` | `@Public()` | Secreto / Interno | Body: `{ user_id_plataforma, plataforma, nombre_completo, telefono, email?, abogado_nombre?, especialidad, descripcion, urgencia, fecha, hora }`. Devuelve `201 Created` con `{ success: true, cita, cliente, abogado, especialidad, mensaje }` o `{ success: false, error }`. |
| `/api/citas/agente/disponibilidad` | `POST` | `@Public()` | Secreto / Interno | Body: `{ especialidad, urgencia, fecha_deseada? }`. Devuelve `{ especialidad, horarios_sugeridos, mensaje }` o `{ error, horarios_sugeridos: [] }`. |
| `/api/citas/agente/disponibilidad-real` | `POST` | `@Public()` | Secreto / Interno | Body: `{ abogado_nombre, fecha }`. Devuelve `{ encontrado, abogado, fecha, horarios_ocupados, horarios_disponibles, mensaje }`. |
| `/api/citas/agente/mis-citas/:user_id_plataforma/:plataforma` | `GET` | `@Public()` | Secreto / Interno | Devuelve `{ cliente, total_citas, citas }` o `{ error, citas: [] }`. |

---

## 3. Otros Endpoints del Backend (CRUDs Administrativos no consumidos por el Frontend)

- `POST/PUT/DELETE /api/abogados` (`@Roles('admin')`)
- `POST/PUT/DELETE /api/oficinas` (`@Roles('admin')`)
- `POST/PUT/DELETE /api/areas-derecho` (`@Roles('admin')`)
- `POST/PUT/DELETE /api/tipos-caso` (`@Roles('admin')`)
- `GET/POST/PUT/DELETE /api/tipos-cita`
- `GET /api/auth/profile`
- `POST /api/auth/logout`

---

## 4. Entidades y Esquema de Base de Datos

El esquema se basa en las 9 tablas de `database.sql`:

1. **`usuarios`:**
   - Columnas: `id` (uuid, PK), `nombre_completo` (varchar 255), `email` (varchar 255, unique), `password` (varchar 255), `rol` (varchar 20, default `'asistente_legal'`), `activo` (bool, default true), `ultimo_acceso` (timestamp), `reset_password_token` (varchar 255), `reset_password_expires` (timestamp), `created_at` (timestamp), `updated_at` (timestamp).
2. **`oficinas`:**
   - Columnas: `id` (uuid, PK), `nombre` (varchar 100), `direccion` (text), `telefono` (varchar 20), `activo` (bool, default true).
3. **`areas_derecho`:**
   - Columnas: `id` (uuid, PK), `nombre` (varchar 50), `descripcion` (text), `color` (varchar 20), `activo` (bool, default true).
4. **`tipos_caso`:**
   - Columnas: `id` (uuid, PK), `area_derecho_id` (uuid, FK `areas_derecho.id`), `nombre` (varchar 100), `descripcion` (text), `activo` (bool, default true).
5. **`tipos_cita`:**
   - Columnas: `id` (uuid, PK), `nombre` (varchar 100), `descripcion` (text), `duracion_estimada_minutos` (integer), `activo` (bool, default true).
6. **`clientes`:**
   - Columnas: `id` (uuid, PK), `nombre_completo` (varchar 255), `telefono` (varchar 20), `email` (varchar 255), `plataforma` (varchar 20: `'telegram'|'whatsapp'|'panel_web'`), `user_id_plataforma` (varchar 100), `created_at` (timestamp), `updated_at` (timestamp).
7. **`abogados`:**
   - Columnas: `id` (uuid, PK), `nombre` (varchar 255), `especialidad` (varchar 50), `email` (varchar 255), `telefono` (varchar 20), `oficina_id` (uuid, FK `oficinas.id`), `plataforma_notificacion` (varchar 20), `user_id_telegram` (varchar 100), `numero_whatsapp` (varchar 20), `recibir_notificaciones` (bool, default true), `activo` (bool, default true), `created_at` (timestamp), `updated_at` (timestamp).
8. **`citas`:**
   - Columnas: `id` (uuid, PK), `cliente_id` (uuid, FK), `abogado_id` (uuid, FK), `area_derecho_id` (uuid, FK), `tipo_caso_id` (uuid, FK nullable), `tipo_cita_id` (uuid, FK nullable), `oficina_id` (uuid, FK nullable), `fecha` (date), `hora` (time), `descripcion` (text), `notas_adicionales` (text), `estado` (varchar 50, default `'pendiente'`), `urgencia` (varchar 20, default `'media'`), `origen` (varchar 50), `telefono_contacto` (varchar 20), `recordatorio_enviado` (bool, default false), `fecha_recordatorio_enviado` (timestamp), `creado_por_usuario_id` (uuid, FK `usuarios.id`), `cancelada_por_usuario_id` (uuid, FK `usuarios.id`), `motivo_cancelacion` (text), `fecha_cancelacion` (timestamp), `created_at` (timestamp), `updated_at` (timestamp).
9. **`notificaciones`:**
   - Columnas: `id` (uuid, PK), `tipo` (varchar 50), `destinatario_tipo` (varchar 20), `destinatario_id` (uuid), `cita_id` (uuid, FK `citas.id`), `plataforma` (varchar 20), `mensaje` (text), `estado` (varchar 20, default `'pendiente'`), `error_mensaje` (text), `enviado_at` (timestamp), `created_at` (timestamp).

---

## 5. Variables de Entorno del Sistema

| Variable | Requerida | Propósito |
| :--- | :--- | :--- |
| `DB_HOST` | Sí | Host de PostgreSQL (ej. `localhost`) |
| `DB_PORT` | Sí | Puerto de PostgreSQL (ej. `5432`) |
| `DB_USERNAME` | Sí | Usuario de la BD (ej. `postgres`) |
| `DB_PASSWORD` | Sí | Contraseña de la BD |
| `DB_DATABASE` | Sí | Nombre de la base de datos (ej. `bufete_genesis`) |
| `JWT_SECRET` | Sí | Secreto para firma y verificación de tokens JWT (64 caracteres hex) |
| `JWT_EXPIRES_IN` | No | Tiempo de expiración del token (default: `24h`) |
| `PORT` | No | Puerto HTTP del backend (default: `3000`) |
| `NODE_ENV` | No | Entorno (`development` / `production`) |
| `CORS_ORIGIN` | No | Origen permitido para CORS (default: `http://localhost:4200`) |
| `N8N_WEBHOOK_SECRET` | No | Secreto para proteger endpoints de webhook/agente |
| `TELEGRAM_BOT_TOKEN` | No | Token del bot de Telegram para notificaciones a abogados |
| `N8N_WEBHOOK_NOTIFICACIONES` | No | URL del webhook para cambios de estado (default: `http://localhost:5678/webhook/notificar-cambio-estado`) |
