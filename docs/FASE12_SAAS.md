# Fase 12: el sistema como servicio para abogados (SaaS)

Decisión del 2026-12-28: el administrador es el dueño de la plataforma, no un miembro del bufete. Lleva cuentas, accesos y consumo; **no ve expedientes**.

## Pasos
| Paso | Contenido | Estado |
|---|---|---|
| 1 | Admin sin acceso a expedientes, analíticas por rol, enlace de acceso | Hecho |
| 2 | Suscripciones, vencimientos, cupo mensual de IA por plan, panel de cobros | Propuesto |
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

## Límites conocidos
- Sin correo, el admin entrega el enlace y podría usarlo él. El abogado lo notaría, porque su contraseña dejaría de servir. Se resuelve en el paso 4 enviándolo por correo.
- Quien administre el servidor o la base de datos puede leer los datos directamente. El bloqueo es de la aplicación, no cifrado de extremo a extremo.
- Las fichas de abogado sin cuenta conservan sus clientes y casos, pero nadie los ve hasta crearles una cuenta vinculada a esa ficha.
