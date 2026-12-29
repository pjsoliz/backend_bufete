# Lista para el abogado que revise los textos legales

Los textos están en `legal/terminos.md` y `legal/privacidad.md`. Son **borradores redactados con ayuda de IA**: describen lo que el sistema hace hoy, pero no son asesoría jurídica. No tienen efecto hasta definir `LEGAL_VIGENTE_DESDE`.

## Decisiones del titular (valores puestos como punto de partida)
| Punto | Valor en el borrador |
|---|---|
| Aviso antes de cambiar precios | 30 días |
| Devoluciones | Meses pagados y no iniciados, si se piden por escrito |
| Aviso antes de borrar datos por falta de pago | 30 días por correo (hoy el sistema nunca los borra solo) |
| Fin del contrato por parte del titular | 30 días de aviso y devolución de lo no usado |
| Límite de responsabilidad | Lo pagado en los últimos 12 meses |
| Respuesta a solicitudes sobre datos | 15 días hábiles |

## Preguntas jurídicas
1. ¿Basta una casilla con registro de fecha y huella del texto para probar la aceptación, o hace falta otra forma? (Ley 164 y su reglamento, D.S. 1793.)
2. ¿Qué exige el reglamento sobre consentimiento para tratar datos personales? Hay fuentes que hablan de consentimiento expreso y escrito; no se pudo confirmar el artículo.
3. ¿Hace falta un contrato de encargo de tratamiento aparte entre el titular y cada abogado?
4. Datos de menores y de procesos familiares: ¿qué cautelas adicionales corresponden?
5. ¿Es válido el límite de responsabilidad frente a la normativa de defensa del consumidor? ¿Se considera consumidor a un abogado?
6. Secreto profesional (Ley 387): ¿puede el abogado guardar expedientes con un tercero y enviar textos seudonimizados a un proveedor extranjero? ¿Qué autorización del cliente necesita?
7. Plazos de conservación de pagos según normas tributarias, y obligación de facturar las suscripciones.
8. Protección de datos: a diciembre de 2026 no se encontró una ley general promulgada, solo proyectos en trámite. Confirmar antes de publicar.

## Afirmaciones que tienen que ser ciertas al publicar
- La clave de Gemini es **de pago** (`GEMINI_PLAN_PAGO=true`). Con el nivel gratuito, la política de privacidad sería falsa; el servidor lo avisa en el registro al arrancar.
- La web y la API usan HTTPS.
- Hay copias de seguridad automáticas en el servidor de producción, y se renuevan.
- El correo está configurado: los textos prometen avisos por correo.
- `LEGAL_ALOJAMIENTO` nombra a los proveedores reales.
