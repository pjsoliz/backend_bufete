# Fase 11: trabajo en paralelo, autorización del cliente, archivado y paginación (2026-12-26)

## Trabajo en paralelo
- La cola de IA atiende `IA_TAREAS_SIMULTANEAS` (4) tareas a la vez y reparte los turnos entre abogados: quien encola muchas no bloquea a los demás.
- Cada abogado puede tener `IA_TAREAS_POR_USUARIO` (5) tareas en curso; el mismo número limita sus borradores en redacción.
- Siguen siendo de uno en uno, a propósito: mensaje por conversación, análisis por documento, borrador por caso y revisión por texto.
- Una especialidad nueva (penal, civil) usa la misma cola: no hay que tocarla. Con el nivel gratuito de Gemini manda su límite por minuto.
- Web: `actividad-agente.service.ts` consulta el estado mientras haya trabajo, muestra el contador en el menú y avisa al terminar.

## Autorización del cliente para usar IA
- `casos.ia_consentimiento_en` / `ia_consentimiento_por`. `PUT /api/casos/:id/consentimiento-ia { otorgado }`; deja una actuación en el historial.
- Con proveedor real, sin autorización la API responde 422 `sin_consentimiento`. Con el falso solo si `IA_EXIGIR_CONSENTIMIENTO=true`.
- Web: `consentimiento.interceptor.ts` pregunta, registra y repite la petición.

## Archivar en vez de borrar
- `DELETE /api/casos/:id` y `/api/clientes/:id` (admin) **archivan**. Solo `?definitivo=true` borra.
- `POST /api/clientes/:id/archivar` y `/restaurar`: 409 `cliente_con_pendientes` si tiene casos abiertos o citas por atender. Un cliente archivado no admite casos ni citas.
- Documentos y conversaciones se siguen borrando (con confirmación); las citas se cancelan.

## Paginación
`GET /api/casos` y `/api/clientes` aceptan `pagina` y `porPagina` (máximo 100); el total llega en la cabecera `X-Total-Count`. Sin `pagina`, el listado completo de siempre.

## Pruebas
`crud-check-archivo.js` (también con `IA_EXIGIR_CONSENTIMIENTO=true`) y `crud-check-paralelo.js` (con `IA_TIEMPO_MAX_MS=2500 IA_REINTENTOS=0`), con `scripts/pruebas-aisladas.sh`.
