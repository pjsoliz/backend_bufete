# Fase 12: el sistema como servicio para abogados (SaaS)

Decisión del 2026-12-28: el administrador es el dueño de la plataforma, no un miembro del bufete. Lleva cuentas, accesos y consumo; **no ve expedientes**.

## Pasos
| Paso | Contenido | Estado |
|---|---|---|
| 1 | Admin sin acceso a expedientes, analíticas por rol, enlace de acceso | Hecho |
| 2 | Suscripciones, vencimientos, cupo mensual de IA por plan, panel de cobros | Hecho |
| 3 | «Mi suscripción», avisos de vencimiento, gracia, solo lectura, exportar y borrar datos | Hecho |
| 4 | Recuperar contraseña por correo y verificación en dos pasos del admin | Hecho |
| 5 | Avisos de vencimiento por correo, borradores de términos y privacidad con su aceptación | Hecho (los textos, sin revisión legal) |
| 6 | Publicación | Propuesto |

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
- Vencer apaga la IA; lo que sigue (gracia y solo lectura) está en el paso 3.
- Costo de la IA: Analíticas lo estima en dólares si se definen `IA_COSTO_USD_MILLON_ENTRADA` e `IA_COSTO_USD_MILLON_SALIDA`.

Límite: varias tareas a la vez pueden pasar un poco del cupo, porque el gasto real se conoce al terminar cada una (como mucho, `IA_TAREAS_SIMULTANEAS` tareas).

## Paso 3: vencimiento y datos propios
Módulo `src/modules/mi-cuenta` (solo abogado, siempre sobre la cuenta autenticada), migración `022_eventos_cuenta.sql`, prueba `scripts/crud-check-mi-cuenta.js`.

| Fase | Cuándo | Qué puede hacer |
|---|---|---|
| `vigente` | hasta `vence_el` | Todo |
| `gracia` | 7 días siguientes (`DIAS_GRACIA`), o sin plan asignado | Todo salvo la IA |
| `lectura` | después | Consultar, descargar, exportar y borrar lo suyo |

- **Solo lectura**: `SoloLecturaGuard` es global y rechaza (403 `suscripcion_solo_lectura`) toda petición de un abogado que no sea GET. Una ruta nueva queda cubierta sola; la excepción es `@PermitidoEnLectura()` (`/auth` y `/mi-cuenta`). Por eso un GET nunca debe modificar datos.
- **Suspender** la cuenta sigue siendo decisión del admin y corta todo el acceso, también la exportación.
- `GET /mi-cuenta/suscripcion`, `/pagos` (sin las notas del admin) y `/datos` (recuento). `CONTACTO_SUSCRIPCIONES` en `.env` es el texto de «Cómo renovar».
- **Exportar** (`POST /mi-cuenta/exportar`, con contraseña): ZIP con CSV para Excel, `datos.json`, documentos originales, escritos en Word y conversaciones. Los archivos se envían según se leen. No incluye los informes de análisis y revisión de la IA.
- **Borrar** (`POST /mi-cuenta/borrar-datos`, con contraseña y la palabra BORRAR): elimina expedientes, conversaciones y archivos; conserva cuenta, suscripción y pagos. Si un cliente tiene un caso o una cita con otro abogado, queda solo su nombre y contacto, sin dueño.
- `eventos_cuenta` guarda quién exportó o borró y cuántos registros, sin nombres.
- **Web**: `/mi-suscripcion` y una franja de aviso a los 7, 3 y 1 días, que se puede cerrar hasta el siguiente; vencida, no se cierra.

## Paso 4: correo y verificación en dos pasos
Módulo `src/modules/correo`, `src/auth/dos-pasos.*` y `src/auth/totp.ts`, migración `023_dos_pasos.sql`, prueba `CORREO=1 bash scripts/pruebas-aisladas.sh 8 acceso` (buzón falso).

- **Correo**: API HTTPS de Brevo, sin SMTP porque Railway lo bloquea en su plan Hobby. Variables `BREVO_API_KEY`, `CORREO_REMITENTE` (verificado en Brevo) y `WEB_URL`; se validan al arrancar. Sin la clave todo sigue como antes y la web no ofrece la recuperación. Texto simple, para que el proveedor no reescriba los enlaces.
- **Recuperar** (`POST /auth/recuperar`): 204 siempre y sin esperar al envío, para no revelar si la cuenta existe. Enlace de un solo uso, 1 hora, y 5 minutos entre dos correos a la misma cuenta. `GET /auth/opciones` dice a la web si está disponible.
- **Enlace del admin**: con correo se envía a su dueño (`{enviadoA, caduca}`) y el token no llega al admin; sin correo, `{token, caduca}`.
- **Avisos** al dueño: cambio de contraseña o de correo (al buzón anterior) y desactivación de los dos pasos.
- **Dos pasos** (`/auth/dos-pasos`, solo admin): TOTP estándar. El secreto se cifra con `ANONIMIZACION_CLAVE`: si esa clave se pierde o cambia, hay que quitar los dos pasos con el script. Diez códigos de respaldo, guardados como huella. Un código no vale dos veces; 5 fallos seguidos bloquean 15 minutos.
- **Acceso**: con dos pasos, `POST /auth/login` devuelve `{requiereCodigo, desafio}`; el desafío dura 5 minutos, no sirve como sesión y se canjea en `POST /auth/login/codigo`. Recuperar la contraseña no quita el segundo paso.
- **Emergencia** (sin teléfono ni códigos de respaldo): `node scripts/quitar-dos-pasos.js <correo>` en el servidor.

## Paso 5: avisos por correo y textos legales
Migración `024_avisos_y_legal.sql`. Pruebas: `CORREO=1 … 9 avisos`, `LEGAL=1 … 9 legal` y `… 9 legal` (borrador).

- **Avisos** (`AvisosVencimientoService`): a los 7, 3 y 1 días, al vencer y al pasar a solo lectura. Se revisa cada hora entre las 8:00 y las 20:00 de Bolivia. `avisos_vencimiento` evita repetir; si el envío falla se reintenta. Un aviso atrasado no se envía: solo el que toca hoy. Sin correo configurado no hace nada.
- **Textos** en `legal/*.md` (Markdown mínimo: título, `##`, párrafos y listas), con los datos del titular en variables `LEGAL_*`. Se leen en `GET /legal/terminos` y `/legal/privacidad` (públicas; web `/legal/...`).
- **Entrada en vigor**: sin `LEGAL_VIGENTE_DESDE` se muestran como borrador y no se pide nada. Con la fecha (exige los demás datos), cada abogado debe aceptarlos. Se guarda la fecha y la huella del texto exacto; cualquier cambio obliga a aceptar de nuevo. Guardar en Git cada versión publicada, para poder demostrar qué decía.
- La aceptación la exige la web, no la API. «Mi suscripción» sigue abierta sin aceptar, para descargar o borrar los datos.
- Antes de ponerlos en vigor: `docs/REVISION_LEGAL.md`.

## Límites conocidos
- Los datos borrados siguen en las copias de seguridad hasta que se renuevan (ver RESPALDOS.md). Los respaldos manuales `antes_NNN.dump` no caducan solos.
- Sin correo configurado, el admin entrega el enlace y podría usarlo él. El abogado lo notaría, porque su contraseña dejaría de servir. Con correo, el enlace va directo a su dueño, pero el admin aún puede cambiar el correo de una cuenta: se avisa a la dirección anterior.
- El servicio de correo recibe nombre, dirección y el enlace. Nunca datos de clientes ni de casos.
- Quien administre el servidor o la base de datos puede leer los datos directamente. El bloqueo es de la aplicación, no cifrado de extremo a extremo.
- Las fichas de abogado sin cuenta conservan sus clientes y casos, pero nadie los ve hasta crearles una cuenta vinculada a esa ficha.
