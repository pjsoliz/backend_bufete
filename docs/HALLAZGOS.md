# REGISTRO DE HALLAZGOS TÉCNICOS Y DISCREPANCIAS
**Bufete Genesis Integrales - Backend**
**Fecha:** Octubre 2026 | **Rama:** `mejoras`

Este documento registra los hallazgos críticos detectados durante la verificación con base de datos real (PostgreSQL 18 en Docker), la inspección del frontend Angular y la comparación del contrato OpenAPI baseline.

---

## 1. Hallazgo Crítico: Discrepancia entre `Usuario.entity.ts` y `database.sql` (Fallo en Login)

### Descripción
Al ejecutar el smoke test e intentar iniciar sesión en `POST /api/auth/login` con las credenciales documentadas (`admin@bufete.com` / `admin123`), el servidor respondió con **HTTP 500 Internal Server Error**.

### Causa Raíz
En los logs de NestJS se registró el error:
```
[ExceptionsHandler] column Usuario.reset_password_token does not exist
QueryFailedError: column Usuario.reset_password_token does not exist
    at AuthService.login (src/auth/auth.service.ts:22:21)
```

Al inspeccionar `database.sql` (cargado en el contenedor `bufete-postgres`):
```sql
CREATE TABLE usuarios (
    id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
    nombre_completo VARCHAR(255) NOT NULL,
    email VARCHAR(255) UNIQUE NOT NULL,
    password VARCHAR(255) NOT NULL,
    rol VARCHAR(20) DEFAULT 'asistente_legal',
    activo BOOLEAN DEFAULT TRUE,
    ultimo_acceso TIMESTAMP,
    created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
```

Sin embargo, en `src/entities/usuario.entity.ts`:
```typescript
  @Column({ type: 'varchar', length: 255, name: 'reset_password_token', nullable: true })
  resetPasswordToken: string | null;

  @Column({ type: 'timestamp', name: 'reset_password_expires', nullable: true })
  resetPasswordExpires: Date | null;
```

Cuando `AuthService.login()` ejecuta `this.usuarioRepository.findOne({ where: { email } })`, TypeORM genera automáticamente un `SELECT` solicitando **todas** las columnas de la entidad `Usuario`, incluyendo `reset_password_token` y `reset_password_expires`. Al no existir dichas columnas en PostgreSQL, la consulta SQL falla inmediatamente.

### Impacto
- Ningún usuario puede iniciar sesión en la aplicación en el estado actual de la base de datos sin antes resolver este desfase.
- **Acción requerida (pendiente de aprobación):** En la base de datos faltan las columnas:
  ```sql
  ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS reset_password_token VARCHAR(255);
  ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS reset_password_expires TIMESTAMP;
  ```
  O alternativamente sincronizar la entidad según la decisión arquitectónica que se tome en la Fase 4.

---

## 2. Dependencia de n8n en `POST /api/citas/notificar-cambio-estado`

### Descripción
El endpoint `POST /api/citas/notificar-cambio-estado` es invocado por el frontend Angular (`CitasService.notificarCambioEstado`) cada vez que un usuario cambia el estado de una cita en el panel administrativo.

### Comportamiento Real sin n8n
El controlador ejecuta:
```typescript
const webhookUrl = process.env.N8N_WEBHOOK_NOTIFICACIONES || 
                   'http://localhost:5678/webhook/notificar-cambio-estado';

try {
  const response = await fetch(webhookUrl, { ... });
  const result = await response.json();
  return { success: true, mensaje: 'Notificaciones enviadas', data: result };
} catch (error) {
  console.error('Error al notificar cambio de estado:', error);
  return { success: false, mensaje: 'Error al enviar notificaciones', error: (error as any).message };
}
```

Al no estar corriendo el servicio de n8n en `http://localhost:5678`:
1. La llamada a `fetch` lanza una excepción interna de red `ECONNREFUSED` (`fetch failed`).
2. El bloque `catch` atrapa el error y retorna el objeto:
   ```json
   {
     "success": false,
     "mensaje": "Error al enviar notificaciones",
     "error": "fetch failed"
   }
   ```
3. Dado que no se lanza una excepción HTTP de NestJS (`HttpException`), Express devuelve la respuesta con código HTTP exitoso (`200 OK` o `201 Created`).
4. En el frontend Angular, la petición se resuelve en el bloque `next` del Observable (no en `error`), por lo que la interfaz no muestra fallo de red al usuario, pero se registran errores en la consola del backend.

---

## 3. Conflicto de Permisos en Actualización de Perfil (`asistente_legal`)

### Descripción
En el frontend Angular, el servicio `AuthService.actualizarPerfil(userId, userData)` invoca:
```typescript
return this.http.put(`${this.apiUrl}/usuarios/${userId}`, userData);
```

### Comportamiento en el Backend
En `src/usuarios/usuarios.module.ts`:
```typescript
@Controller('usuarios')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('admin')
export class UsuariosController {
  ...
  @Put(':id')
  async update(@Param('id') id: string, @Body() updateUsuarioDto: UpdateUsuarioDto) {
    return this.usuariosService.update(id, updateUsuarioDto);
  }
}
```

### Resultado
El controlador `UsuariosController` tiene asignado `@Roles('admin')` a nivel de clase completa.
Cuando un usuario con rol `asistente_legal` intenta actualizar sus propios datos personales desde el panel web, el `RolesGuard` intercepta la petición, verifica que `user.rol !== 'admin'` y arroja inmediatamente:
```json
{
  "statusCode": 403,
  "message": "No tienes permisos para acceder a este recurso",
  "error": "Forbidden"
}
```
**Conclusión:** Los asistentes legales actualmente no pueden editar su propio perfil a través de este endpoint.

---

## 4. Interceptor HTTP del Frontend Angular (`AuthInterceptor`)

### Verificación
Se revisó el archivo `C:\Users\Pedro\bufete\frontend_bufete\src\app\core\interceptors\auth.interceptor.ts`:
```typescript
intercept(req: HttpRequest<any>, next: HttpHandler): Observable<HttpEvent<any>> {
  const token = this.authService.getToken();
  
  let authReq = req;
  if (token) {
    authReq = req.clone({
      setHeaders: {
        Authorization: `Bearer ${token}`
      }
    });
  }
  return next.handle(authReq)...
}
```

### Conclusión
`AuthInterceptor` inyecta el encabezado `Authorization: Bearer <token>` en **todas** las peticiones HTTP que realiza el frontend si el usuario tiene una sesión activa en `localStorage`. Por lo tanto, peticiones como `POST /api/citas/notificar-cambio-estado` **sí viajan con el token JWT adjunto** desde el cliente web.

---

## 5. Códigos de Estado HTTP en OpenAPI Baseline vs Documentación

1. **`POST /api/citas/notificar-cambio-estado`:**
   - En NestJS, cualquier método `@Post()` sin decorador explícito `@HttpCode()` devuelve por defecto `201 Created`.
   - En `docs/openapi.baseline.json` está registrado como `201`.
   - Se ajusta `docs/contract.baseline.md` para reflejar `201 Created` en lugar de `200 OK`.
2. **Endpoints con `@HttpCode(HttpStatus.OK)` explícito:**
   - `POST /api/auth/login`: `200 OK` (correcto).
   - `POST /api/auth/recuperar-contrasena`: `200 OK` (correcto).
   - `POST /api/auth/restablecer-contrasena`: `200 OK` (correcto).
