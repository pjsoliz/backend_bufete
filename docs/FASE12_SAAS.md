# Fase 12: el sistema como servicio para abogados (SaaS)

Decisión del 2026-12-28: el administrador es el dueño de la plataforma, no un miembro del bufete. Lleva cuentas, accesos y consumo; **no ve expedientes**.

## Pasos
| Paso | Contenido | Estado |
|---|---|---|
| 1 | Admin sin acceso a expedientes, analíticas por rol, enlace de acceso | Hecho |
| 2 | Suscripciones, vencimientos, cupo mensual de IA por plan, panel de cobros | Hecho |
| 3 | «Mi suscripción», avisos de vencimiento, gracia, solo lectura, exportar y borrar datos | Propuesto |
| 4 | Recuperar contraseña por correo, 2FA del admin, documentos legales, publicación | Propuesto |

## Paso 1: reglas
- Clientes, casos, citas, bloqueos, documentos, anonimización, admisiones, análisis, escritos, revisiones y agente: `@Roles("abogado")`. El admin recibe 403 en todas las rutas; `scripts/crud-check-plataforma.js` las recorre desde el OpenAPI, así que una ruta nueva sin proteger hace fallar la prueba.
- Una cuenta con expedientes no se elimina ni se vincula a otra persona (409 `cuenta_con_expedientes`, 409 `ficha_vinculada`): se suspende y no se pierde nada.
- El admin no escribe contraseñas. `POST /usuarios/:id/enlace-acceso` da un token de un solo uso (48 h); pedir otro anula el anterior.
- `GET /reportes/plataforma?meses=3..12`: cuentas, altas, último acceso, tareas y tokens de IA por cuenta. Solo recuentos.

## Web
- `/analiticas` es una sola dirección con dos pantallas según el rol (`canMatch: [soloAdmin]`): plataforma para el admin y práctica propia para el abogado. `/desempeno`, `/dashboard` y `/reportes` redirigen ahí.
- `/auth/acceso#<token>`: el abogado crea su contraseña. El token va tras `#` para que no llegue a los registros del servidor.

## Paso 2: suscripciones
Módulo `src/modules/suscripciones` (solo admin), migración `021_suscripciones.sql`, prueba `scripts/crud-check-suscripciones.js`.

- **Planes** (`/planes`): nombre, precio en bolivianos y tokens de IA por mes. No se borran, se dejan de ofrecer; siempre queda uno activo.
- **Suscripción**: una por cuenta. `vence_el` es el último día cubierto (hora de Bolivia). Una cuenta nueva nace con 14 días de prueba en el plan activo más barato, en la misma transacción que el usuario.
- **Pagos** (`POST /suscripciones/:usuarioId/pagos`): registran dinero ya cobrado fuera del sistema. Extienden desde el final de lo vigente o, si venció, desde hoy; el plan elegido rige desde ya, sin prorrateo. Dos pagos simultáneos se aplican uno tras otro.
- **Anular**: solo el último pago vigente y si la suscripción no se tocó después; restaura plan, prueba y fecha. El pago queda en el historial y deja de contar como ingreso.
- **Ajustar** (`PUT /suscripciones/:usuarioId`): cortesías y correcciones sin pago.
- **IA**: `SuscripcionesService.bloqueoIa` se consulta en `IaColaService.ejecutar`, por donde pasa toda llamada al proveedor. Códigos `suscripcion_vencida` (también sin plan) y `cupo_mensual` (mes calendario). El consumo sale de `ia_auditoria`. Los topes diarios de `.env` siguen como freno aparte.
- Vencer solo apaga la IA. El acceso lo corta el admin suspendiendo la cuenta; la gracia y el modo de solo lectura son del paso 3.
- Costo de la IA: Analíticas lo estima en dólares si se definen `IA_COSTO_USD_MILLON_ENTRADA` e `IA_COSTO_USD_MILLON_SALIDA`.

Límite: varias tareas a la vez pueden pasar un poco del cupo, porque el gasto real se conoce al terminar cada una (como mucho, `IA_TAREAS_SIMULTANEAS` tareas).

## Límites conocidos
- Sin correo, el admin entrega el enlace y podría usarlo él. El abogado lo notaría, porque su contraseña dejaría de servir. Se resuelve en el paso 4 enviándolo por correo.
- Quien administre el servidor o la base de datos puede leer los datos directamente. El bloqueo es de la aplicación, no cifrado de extremo a extremo.
- Las fichas de abogado sin cuenta conservan sus clientes y casos, pero nadie los ve hasta crearles una cuenta vinculada a esa ficha.
