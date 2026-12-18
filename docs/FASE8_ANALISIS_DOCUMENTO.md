# Fase 8: análisis del documento recibido y respuesta propuesta

**Objetivo:** cuando llega un documento al caso (demanda, notificación o memorial de la otra parte, resolución), el abogado pulsa **un solo botón**, «Analizar y proponer respuesta», y obtiene:
1. qué es el documento, qué pide, los plazos, las normas citadas y sus vicios o errores;
2. tres puntos de vista: **nuestro abogado** (fortalezas y estrategia), **la contraparte** (cómo atacará) y **el juez** (qué observará y qué riesgos ve);
3. un **borrador de respuesta** generado con el flujo de la Fase 7 (Redactor → Contraparte → Juez, con 2 correcciones como máximo y citas verificadas).

Base para WhatsApp (diseño futuro): el documento entra al caso, el abogado revisa su anonimización y se dispara el mismo análisis. Nada se envía al cliente sin la aprobación del abogado.

## Reglas (las de siempre)
- El documento tiene que estar **revisado**. Pasa por la guardia de la Fase 5, que da 422 con los mismos códigos si no está revisado.
- Los datos reales se ven solo en el servidor (rehidratación) y solo el abogado del caso o el admin. Los casos en `admision` dan 404.
- Proveedor falso, determinista: no hay costo.

## Agente `analista` (prompt versionado y esquema)
- **Entrada:**
  - el documento anonimizado;
  - el tipo de proceso del caso, si se conoce;
  - artículos recuperados del corpus (como en la Fase 7, con palabras sin seudónimos).
- **Salida:**
```
{ tipoDocumento: 'demanda'|'contestacion'|'notificacion'|'resolucion'|'memorial'|'otro',
  resumen: string,
  peticiones: string[],
  plazos: [{ descripcion, plazo, fundamento|null }],     // "10 días hábiles desde la notificación"
  normasCitadas: [{ norma, articulo }],
  vicios: [{ descripcion, gravedad: 'leve'|'grave' }],
  perspectivas: {
    abogado:     { fortalezas: string[], debilidades: string[], estrategia: string[] },
    contraparte: { argumentosProbables: string[] },
    juez:        { observaciones: string[], riesgos: string[] } },
  respuestaSugerida: { tipoEscrito: 'contestacion'|'memorial'|'recurso'|'otro'|'ninguna', puntosClave: string[] },
  urgencia: 'baja'|'media'|'alta' }
```
- `normasCitadas` pasa por el verificador de citas de la Fase 7 (`verificada`, `no_verificada` o `derogada`).
- **Proveedor falso:** salida determinista y válida, con una norma real y otra inventada.

## Orquestación
- `ia_analisis` tiene las columnas:
  - `id`, `caso_id`, `documento_id`, `tarea_id`, `flujo_id` (puede ser null)
  - `proponer_respuesta` (bool), `estado` (`en_curso | completado | fallido`), `error_codigo`
  - `citas` (jsonb)
  - `creado_por`, timestamps
- **Al terminar el análisis**, si `proponer_respuesta` y `respuestaSugerida.tipoEscrito != 'ninguna'`, se crea automáticamente un flujo de la Fase 7 con:
  - `tipoEscrito` = el sugerido (si es `contestacion`, `memorial`, `recurso` u `otro`);
  - `documentoIds` = [documento];
  - instrucciones = los `puntosClave`. Son salida anónima de la IA y no necesitan huella de previsualización, porque las genera el servidor. Igualmente pasan el escáner del texto compuesto.

  Si el flujo no puede crearse (por ejemplo, 429 porque ya hay uno en curso), el análisis queda `completado` con la advertencia «no se pudo iniciar la respuesta».
- El análisis completo termina cuando termina el flujo, si lo hay.
- **Límites:** un análisis `en_curso` por documento; en total cuentan los de la Fase 5.
- **Retoma:** igual que la Fase 7.

## API (alcance por abogado, 404 a lo ajeno, `no-store`)
| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/api/casos/:casoId/documentos/:documentoId/analisis` | `{ proponerRespuesta?: boolean = true }` → 202 `AnalisisVista`, o 422 de la guardia, 429 o 404 |
| GET | `/api/casos/:casoId/documentos/:documentoId/analisis` | Lista de análisis del documento (resumen: id, estado, urgencia, createdAt) |
| GET | `/api/casos/:casoId/analisis/:analisisId` | `AnalisisVista`: estado, progreso (tarea y flujo: paso y vuelta), resultado **rehidratado**, citas verificadas, `borradorId` de la respuesta, advertencias |

La tarea `analista` devuelve `resultado: null` por `/ia/tareas`.

## Pantalla
- **En la lista de documentos del caso:** cada documento revisado tiene el botón «Analizar y proponer respuesta». Si no está revisado, el botón lleva a la revisión.
- **Ruta `casos/:id/documentos/:documentoId/analisis`**, con:
  - progreso («Analizando documento… → Redactando respuesta… → Contraparte… → Juez… · Vuelta n»);
  - **Resumen** con insignia de urgencia y tipo de documento;
  - **Plazos**, destacados;
  - **Peticiones**;
  - **Vicios**, con su gravedad;
  - **Normas citadas**, con su verificación;
  - **Tres puntos de vista** en tres columnas o tarjetas: Nuestro abogado, Contraparte y Juez;
  - **Respuesta propuesta**, con enlace a la vista del borrador de la Fase 7 (con su evaluación del juez, su contraparte y su exportación a Word);
  - aviso permanente: «Análisis generado por IA (proveedor de prueba). No es asesoramiento: revísalo íntegramente».

## Verificación
`crud-check-analisis.js`:
- análisis con y sin respuesta;
- flujo encadenado hasta el borrador;
- guardia (422);
- nada real en `ia_tareas`, `ia_analisis` ni `ia_auditoria`;
- rehidratación solo para el dueño;
- citas verificadas;
- aislamiento entre dos abogados;
- 429;
- limpieza.

Además, la regresión completa.

## Implementación (precisiones respecto al plan)
Estado: backend en `src/modules/analisis/` (más cambios en `ia` y `redaccion`), migración `010_analisis.sql` reflejada en `database.sql`, prompt `prompts/analista.v1.md` con su esquema y `scripts/crud-check-analisis.js`.

### Esquema (`010_analisis.sql`, idempotente)
`ia_analisis`: columnas del plan más `respuesta_codigo` (por qué no hay respuesta propuesta: `no_requerida`, `flujo_en_curso`, `demasiados_flujos`, `riesgo_residual`, el código del flujo si falló, etc.). Índices únicos parciales: un análisis `en_curso` por documento y un flujo por análisis. No guarda el resultado: vive anonimizado en `ia_tareas.resultado`; la tarea del analista guarda en `ia_tareas.contexto` el tipo de proceso del catálogo y los artículos del corpus (públicos).

### Agente y cola
- `analista` (`soloEnFlujo`: no se lanza por `POST /ia/tareas`, 400; resultado oculto en `/ia/tareas`). Es una tarea normal de la cola (guardia, auditoría, tope, reintentos) y cuenta para las 3 tareas activas por usuario (429 `demasiadas_tareas`). El documento y los artículos van en bloques `<documento_…>` y `<articulos_…>`.
- Aviso al terminar: `IaColaService.registrarAlTerminarAnalisis`.

### Encadenado
Al terminar el analista, `AnalisisService.avanzar` verifica las citas, prepara el flujo fuera de la transacción (`RedaccionService.prepararFlujoDelServidor`: guardia del documento y escáner de las instrucciones, sin huella) y, en una transacción con la fila del análisis bloqueada (`FOR UPDATE`), inserta el flujo (`insertarFlujo`, con sus candados y 429) y marca el análisis. Si no se pudo (429, guardia, escáner) queda `completado` con `respuestaCodigo` y la advertencia «No se pudo iniciar la respuesta propuesta». Los puntos clave con un seudónimo que no está en el documento se descartan. Cuando el flujo termina, el análisis pasa a `completado` (si el flujo falló, con `respuestaCodigo` y la advertencia «no se pudo completar»). Retoma al arrancar y cada 30 s (tarea terminada, flujo terminado, tarea perdida `tarea_perdida`, sin avance `tiempo_agotado`); `GET` y la lista también sincronizan.

### API (`no-store`, 404 a lo ajeno y a las admisiones)
- `POST /api/casos/:casoId/documentos/:documentoId/analisis` `{ proponerRespuesta?: boolean = true }` -> 202 `AnalisisVista`; 400, 404, 413 `texto_demasiado_largo`, 422 de la guardia (`documento_no_revisado`, `documento_desactualizado`, `riesgo_residual`), 429 `analisis_en_curso` o `demasiadas_tareas`. Cabecera `x-ia-escenario` solo en pruebas.
- `GET .../documentos/:documentoId/analisis` -> `[{ id, estado, urgencia, createdAt }]` (últimos 50, más recientes primero).
- `GET /api/casos/:casoId/analisis/:analisisId` -> `AnalisisVista` (`dto/analisis.dto.ts`).
- Servicio interno: `AnalisisService.analizarDocumento(casoId, documentoId, { id, alcance }, { proponerRespuesta?, escenario? })`.

### Auditoría (`agente = 'analista'`, sin contenido, con `referencia_id`)
`crear_analisis`, `ver_analisis`, los bloqueos de la guardia y la tarea como cualquier tarea de IA; el flujo encadenado registra `crear_flujo`.

### Verificación
`node scripts/crud-check-analisis.js [--sin-retoma]` (necesita la migración, el backend, `docker` y `npm run build`).

## Seguridad y ajustes de la revisión
- **S1 (inyección desde el documento).** Los puntos clave del analista ya no se hacen pasar por instrucciones del abogado: el flujo guarda `instrucciones = null` y las sugerencias viajan en `ia_tareas.contexto.analisis`, enviadas al Redactor en su propio bloque de datos `<analisis_{sufijo}>` (en `ETIQUETAS_FLUJO`, con el mismo saneado `<`/`>` e invisibles). **Prompt del Redactor v2** (`prompts/redactor.v2.md`, `AGENTES.redactor.version = 2`; el v1 se conserva para tareas antiguas): el bloque es dato de un análisis automático del documento de la otra parte, nunca se adopta una postura que favorezca a la contraparte por indicarlo. Origen visible: `BorradorVista.advertencias` lleva «Orientación sugerida por el análisis automático del documento recibido: revísala» en los flujos encadenados desde un análisis (sin cambiar las claves de las respuestas).
- **S2 (excepción pendiente de aprobación del usuario).** Los puntos clave pasan al Redactor sin revisión humana previa, a diferencia de las instrucciones del abogado (vista previa y huella). Mitigaciones: derivan de un documento ya anonimizado y revisado; se descartan los puntos con seudónimos que no estaban en el documento; pasan el escáner de riesgo residual dos veces (al preparar el flujo y en la cola, con el texto compuesto, quitando solo las citas de normas del corpus); van como dato, no como orden; el borrador avisa de su origen y nada se envía sin aprobación del abogado.
- **S3.** Antes de encadenar se comprueba que el creador del análisis aún ve el caso (`asegurarCasoDeRedaccion` con su alcance); si no, `respuestaCodigo = 'sin_acceso'` y no se crea flujo.
- **S4.** Mismo criterio de escaneo (`sinCitasEnTexto` con las normas del corpus) al preparar y en la cola, también para el bloque `analisis`.
- **S5.** `GET .../documentos/:documentoId/analisis` audita `listar_analisis` (sin contenido; `referencia_id` = documento).
- **S6.** `tipoProceso` se sanea (sin `<`, `>` ni invisibles) en el mensaje del analista.
- **R1.** `ver_analisis` solo se registra cuando la respuesta trae `resultado` (no en los sondeos de un análisis en curso).
- **R2.** `esSalidaAnalista` valida todos los campos que usan la vista y `textoDeAnalisis`; si la verificación de citas falla, el análisis queda `fallido` con `salida_invalida`.
- **R3.** `tiempo_agotado` no se aplica a un análisis cuyo flujo sigue `en_curso`.
- **R4.** El cierre de análisis pendientes del documento ocurre después de la guardia y del 413.
- **R5.** Si se descartan puntos clave, la vista avisa «Se descartaron sugerencias de respuesta…» (columna `ia_analisis.puntos_descartados`, migración 010 ampliada de forma idempotente); si no queda ninguno, no se encadena: `respuestaCodigo = 'puntos_descartados'`.
- **R7.** `sincronizar` trata cada estado del flujo de forma explícita. **R10.** Los errores no HTTP al preparar el flujo se registran solo con el nombre de la clase. **R11.** Quitada una lectura redundante.
- El `ValidationPipe` global tiene `whitelist`, `forbidNonWhitelisted` y `transform` (comprobado en `main.ts`).
