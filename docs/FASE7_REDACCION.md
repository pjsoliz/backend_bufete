# Fase 7: agentes Redactor, Contraparte y Juez

Objetivo: a partir de los documentos revisados de un caso, el sistema produce un **borrador de escrito**. Un segundo agente lo ataca como lo haría la parte contraria y un tercero lo evalúa como un juez, con una rúbrica. El borrador se corrige como máximo dos veces. El abogado recibe un borrador final con un informe de riesgos, lo edita, lo aprueba o lo descarta, y lo exporta a Word.
Se usa el proveedor falso, sin costo. **Nada se presenta ni se envía sin la aprobación del abogado.**

## 1. Flujo de redacción (`ia_flujos`)
- Columnas:
  - `id`, `caso_id`, `tipo_escrito` (`demanda | contestacion | memorial | recurso | otro`)
  - `documento_ids`, `instrucciones_anonimas` (texto)
  - `estado` (`en_curso | completado | fallido`), `vuelta` (0..2), `paso_actual` (`redactor | contraparte | juez`)
  - `tarea_actual_id`, `borrador_id`, `error_codigo`
  - `creado_por_usuario_id`, timestamps
- Orquestación en el servidor, sin intervención:
  1. Redactor.
  2. Contraparte.
  3. Juez.
  4. Si el juez devuelve correcciones obligatorias y `vuelta < 2`: Redactor (corrige con el informe de la contraparte y la evaluación del juez), luego Contraparte y Juez otra vez.
  5. Fin.
- Cada paso es una `ia_tarea` normal: pasa por la guardia, la auditoría, el tope y los reintentos de la Fase 5. Cuando una tarea del flujo termina, la cola encola la siguiente. Si una falla, el flujo queda `fallido` con su código.
- **Instrucciones del abogado** (texto libre, por ejemplo «enfatizar el interés superior de los hijos»):
  - antes de guardarlas se anonimizan con el motor y el mapa del caso;
  - pasan el escáner residual; si hay riesgos, 422 `riesgo_residual` con las posiciones;
  - solo se guarda la versión anónima.
- **Artículos recuperados:**
  - antes del Redactor, el servidor busca en el corpus (`normas.buscar`) con palabras del tipo de escrito y de los hechos anonimizados (sin seudónimos);
  - toma los 8 más pertinentes;
  - los pasa al agente con la norma, el número y el texto.
  - Los artículos son públicos y no pasan por la guardia de datos personales.
- Límite: un flujo `en_curso` por caso y 2 por usuario (429).

## 2. Agentes (configuración: prompt versionado + esquema)
| Agente | Entrada | Salida JSON |
|---|---|---|
| `redactor` | Documentos anonimizados, tipo de escrito, instrucciones anónimas, artículos recuperados; en las vueltas, también el borrador anterior, el informe de la contraparte y la evaluación del juez | `{ titulo, secciones: [{ titulo, contenido }], petitorio: string[], citas: [{ norma, articulo }] }` |
| `contraparte` | Borrador + hechos | `{ argumentos: string[], excepciones: string[], pruebasContrarias: string[], debilidades: string[] }` |
| `juez` | Borrador + informe de la contraparte | `{ puntuaciones: { requisitosFormales (0-20), fundamentoNormativo (0-25), coherencia (0-15), interesSuperior (0-15), prueba (0-15), claridad (0-10) }, hallazgosCriticos: string[], correccionesObligatorias: string[], riesgo: 'bajo'\|'medio'\|'alto' }` |

- No hay «probabilidad de ganar».
- El proveedor falso genera salidas deterministas y válidas para los tres agentes:
  - el redactor arma secciones con los hechos (seudónimos) y cita los artículos recuperados más uno inventado («Art. 999 de la Ley 603»), para probar el verificador;
  - el juez exige correcciones en la vuelta 0 y no en la 1, para probar las vueltas.

## 3. Verificador de citas
- Fuentes de las citas: las de `citas` y las que aparecen en el texto con el patrón «Art./Artículo N (de la) Ley N».
- Cada una se comprueba con `verificarCita` contra el corpus y queda en uno de tres estados: `verificada`, `no_verificada` o `derogada`. Una cita está derogada si el artículo existe pero no está vigente.
- El resultado se guarda en el borrador. La interfaz marca **NO VERIFICADO** en rojo.

## 4. Borradores (`ia_borradores`, versionados)
- Columnas:
  - `id`, `caso_id`, `flujo_id`, `version`
  - `contenido_anonimo` (JSONB, salida del redactor), `informe_contraparte` (JSONB), `evaluacion_juez` (JSONB), `citas` (JSONB con su estado)
  - `contenido_editado` (texto, opcional), `estado` (`borrador | aprobado | descartado`)
  - `aprobado_por`, `aprobado_en`, `creado_por`, timestamps
- Lo que viene de la IA se guarda **anonimizado**.
- El servidor rehidrata solo al mostrarlo al abogado del caso, con los seudónimos enviados en el flujo, como en la Fase 5.
- La edición del abogado (`contenido_editado`) es su propio texto, ya con datos reales. Se guarda como un documento del caso: está en el servidor y **nunca se envía a la IA**.
- Cada edición o corrección crea una versión nueva. Las versiones aprobadas no se editan.
- **Exportar a DOCX:** se genera en el servidor sin dependencias nuevas (ZIP con `zlib` y XML mínimo de WordprocessingML). Usa el contenido editado o, si no lo hay, el rehidratado. La descarga lleva `attachment`, `no-store` y se registra en la auditoría.

## 5. API (alcance por abogado, 404 a lo ajeno, `no-store`)
| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/api/casos/:casoId/redaccion` | `{ tipoEscrito, documentoIds, instrucciones? }`: crea el flujo y encola el Redactor. 202, o 422 de la guardia |
| GET | `/api/casos/:casoId/redaccion` | Lista los flujos del caso, con estado, vuelta y paso |
| GET | `/api/casos/:casoId/redaccion/:flujoId` | Detalle y progreso |
| GET | `/api/casos/:casoId/borradores` | Lista: versión, estado, fecha y riesgo |
| GET | `/api/casos/:casoId/borradores/:id` | Borrador rehidratado + informe + evaluación + citas verificadas + advertencias |
| PUT | `/api/casos/:casoId/borradores/:id` | `{ contenidoEditado }`: crea una versión nueva |
| POST | `/api/casos/:casoId/borradores/:id/aprobar` · `/descartar` | Cambia el estado. Aprobar exige que no queden citas `no_verificada` sin confirmar, o `{ aceptarCitasNoVerificadas: true }` |
| GET | `/api/casos/:casoId/borradores/:id/docx` | Descarga |

Las tareas de `redactor`, `contraparte` y `juez` devuelven `resultado: null` por `/ia/tareas`, como la admisión. Su contenido solo sale por `/borradores`.

## 6. Pantalla
Sección «Borradores con IA» en el detalle del caso:
- **Nuevo borrador:**
  - eligir el tipo de escrito, los documentos revisados y las instrucciones;
  - ver el progreso del flujo («Redactando… · Contraparte analizando… · Juez evaluando… · Vuelta 2 de 2»).
- **Lista de versiones** con su estado y riesgo.
- **Vista del borrador**, en pestañas:
  - **Borrador:** editor de texto simple con las citas marcadas como verificadas o NO VERIFICADO;
  - **Contraparte:** argumentos, excepciones y debilidades;
  - **Juez:** puntuación por criterio sobre la rúbrica, hallazgos críticos, correcciones y riesgo cualitativo;
  - **Historial.**
- **Botones:** Guardar edición (nueva versión), Aprobar (avisa si hay citas sin verificar), Descartar y Exportar a Word.
- **Aviso permanente:** «Borrador generado por IA (proveedor de prueba). No es asesoramiento: revísalo íntegramente antes de usarlo.»

## Verificación
- `scripts/crud-check-redaccion.js`:
  - flujo completo con 2 vueltas;
  - las tres tareas pasan la guardia;
  - nada real en `ia_tareas`, `ia_flujos`, `ia_borradores.contenido_anonimo` ni `ia_auditoria`; datos reales solo en el GET del dueño;
  - las instrucciones con un nombre real se anonimizan y, si queda riesgo, dan 422;
  - verificador: la cita inventada queda `no_verificada` y una real `verificada`;
  - versiones y edición; aprobar con y sin aceptar las citas no verificadas;
  - DOCX válido: empieza por `PK` y contiene `word/document.xml`;
  - aislamiento entre dos abogados; 429 de flujos;
  - limpieza.
- Regresión de todos los crud-check.

## Implementación (precisiones respecto al plan)
Estado: backend implementado en `src/modules/redaccion/` (más cambios en `ia`, `normas` y `anonimizacion`), migración `009_redaccion.sql` reflejada en `database.sql` y `scripts/crud-check-redaccion.js`. **Pendiente de aplicar y verificar contra la base**: al cierre la base (Docker) y el backend no estaban en marcha, así que el respaldo previo (`antes_009.dump`), la aplicación de la migración y la ejecución de los `crud-check` quedan por hacer (ver «Verificación»).

### Esquema (`009_redaccion.sql`)
- `ia_flujos`: columnas del plan más `seudonimos_enviados TEXT[]` (los de los documentos y las instrucciones: solo esos se rehidratan en el borrador) y `escenario` (solo pruebas). Un índice único parcial deja un solo flujo `en_curso` por caso.
- `ia_borradores`: columnas del plan; `UNIQUE (flujo_id, version)`. `contenido_editado` lleva un `COMMENT` y un comentario en la entidad: es texto real y ninguna ruta de IA lo lee.
- `ia_tareas`: `flujo_id` (FK con cascada), `flujo_vuelta` y `contexto JSONB` (la entrada **anónima** de cada paso: tipo de escrito, instrucciones anónimas, artículos, borrador anterior, informe y evaluación). Índice único `(flujo_id, agente, flujo_vuelta)`: un paso por vuelta, sin duplicados.
- `ia_auditoria.referencia_id` (id del flujo o del borrador). Sigue sin contenido.

### Orquestación
- `IaColaService.registrarAlTerminar` avisa al `OrquestadorService` (módulo `redaccion`) cuando una tarea con `flujo_id` termina. Cada avance es una transacción que bloquea la fila del flujo (`FOR UPDATE`) y solo actúa si la tarea terminada sigue siendo `tarea_actual_id`; el índice único es la segunda barrera contra duplicados.
- Tarea fallida: el flujo queda `fallido` con su `errorCodigo` (`tope_diario`, `riesgo_residual`, `salida_invalida`, `error_proveedor`, `tiempo_agotado`...). Una tarea perdida: `tarea_perdida`.
- Al arrancar y cada 30 s, `retomar()` avanza los flujos `en_curso` cuya tarea actual ya está `completada` o `fallida`.
- Se crea una versión del borrador cuando termina **el juez de cada vuelta** (Redactor + Contraparte + Juez de esa vuelta). Con el proveedor falso: vuelta 0 (v1, riesgo medio) y vuelta 1 (v2, riesgo bajo). `vuelta` del flujo = correcciones hechas (0 a 2). Con 2 correcciones y el juez aún exigiendo, el flujo termina igual (`completado`, riesgo del juez visible).
- Las tareas del flujo no cuentan para el tope de 3 tareas activas por usuario (lo acotan los flujos: 1 por caso y 2 por usuario, ambos **429** con `codigo` `flujo_en_curso` y `demasiados_flujos`).
- Los agentes `redactor`, `contraparte` y `juez` (`soloEnFlujo`) no se lanzan por `POST /ia/tareas` (400). `GET /ia/tareas[/:id]` devuelve `resultado: null` para ellos y no registra `ver_resultado_ia`.

### Instrucciones del abogado
Se anonimizan con `AnonimizacionService.anonimizarTextoLibre` (motor y mapa del caso, sin `documentoId`) y pasan por `riesgosDelTexto`. **Decisión sobre nombres nuevos:** no se registran en el mapa. Escribir en el mapa invalidaría la revisión de todos los documentos del caso y guardaría un dato real que ningún documento respalda. Un dato que no está en los documentos del caso recibe un seudónimo que no existe en el mapa y el escáner lo marca como `SEUDONIMO_DESCONOCIDO`: 422 `riesgo_residual` con `campo: "instrucciones"` y `riesgos` (posiciones sobre el texto anónimo, sin el valor). Los nombres que sí aparecen en los documentos se sustituyen por su seudónimo y se aceptan. Se guarda solo la versión anónima (`ia_flujos.instrucciones_anonimas`); el 422 no repite el texto. Límite: 2000 caracteres (400).

### Guardia sobre el texto compuesto
- Documentos: la guardia de la Fase 5 en `POST` (síncrona, 422) y otra vez en cada una de las tres tareas.
- Texto compuesto (instrucciones anónimas + borrador anterior + informe + evaluación): antes de enviar, la cola lo pasa por `riesgosDelTexto`; si hay algo, la tarea falla con `riesgo_residual` **sin llamar al proveedor** (el flujo queda `fallido`). Las citas legales del texto («Art. N de la Ley N») se sustituyen por «cita» solo para este escaneo: una norma no es un nombre. Efecto de diseño: si la IA devuelve un seudónimo que no existe en el caso, el flujo se corta antes de la Contraparte.
- Los artículos recuperados son públicos: van en su propio bloque `<articulos_XXXXXXXX>` (delimitado con sufijo aleatorio y `<`/`>` neutralizados) y no pasan por la guardia de datos personales. Los hechos y las instrucciones, en `<documento_…>` e `<instrucciones_…>`; el borrador, el informe y la evaluación, en `<borrador_…>`, `<informe_contraparte_…>` y `<evaluacion_juez_…>`.
- `seudonimos_enviados` del flujo = los de los documentos y las instrucciones (nunca los que aparecen en una salida anterior de la IA, para que un seudónimo inventado no se vuelva «enviado»).

### Artículos recuperados
`consultaDeArticulos` (`articulos.ts`): palabras del tipo de escrito y las 12 más frecuentes (5+ letras, sin vacías) de los textos **ya anonimizados** con los seudónimos quitados, unidas con `or`; `NormasService.buscar` y los 8 primeros, con su texto (`textosDeArticulos`, máximo 1500 caracteres cada uno).

### Verificador de citas
`verificador-citas.ts` + `normas/citas-en-texto.ts` (regex acotada: números de 1 a 4 dígitos, «Ley N» o «Código» más 1 a 4 palabras de hasta 20 letras; sin cuantificadores anidados). Estados: `verificada`, `no_verificada` (con `motivo`: `formato_no_reconocido | norma_no_encontrada | articulo_no_encontrado`) y `derogada` (existe y no está vigente). Máximo 60 citas distintas por borrador. En un texto editado se verifican las citas **del texto** (lo que el abogado va a usar).

### API (`Cache-Control: no-store`, roles `admin` y `abogado`, 404 a lo ajeno)
Los casos en estado `admision` dan **404** en todas estas rutas (una admisión no existe fuera de `/admisiones`).

**`POST /api/casos/:casoId/redaccion`** `{ tipoEscrito: 'demanda'|'contestacion'|'memorial'|'recurso'|'otro', documentoIds: uuid[1..10], instrucciones?: string(<=2000) }` -> **202** `FlujoVista`. Cabecera `x-ia-escenario` solo en pruebas (`ok|fallo|lento|invalido|inventa|exigente`). Errores: 400 (validación), 404 (caso o documento ajeno/inexistente, o admisión), 422 de la guardia `{ statusCode, error, message, codigo: 'documento_no_revisado'|'documento_desactualizado'|'riesgo_residual', documentoId, riesgos? }`, 422 de las instrucciones `{ statusCode, error, message, codigo: 'riesgo_residual', campo: 'instrucciones', riesgos: [{categoria, inicio, fin}] }`, 413 `texto_demasiado_largo`, 429 `{ statusCode, error, message, codigo: 'flujo_en_curso'|'demasiados_flujos' }`.

`FlujoVista`: `{ id, casoId, tipoEscrito, documentoIds, estado: 'en_curso'|'completado'|'fallido', vuelta: 0..2, maxVueltas: 2, pasoActual: 'redactor'|'contraparte'|'juez', tareaEstado: 'en_cola'|'procesando'|'completada'|'fallida'|null, errorCodigo: string|null, borradorId: string|null, createdAt, updatedAt }`.
- `GET /redaccion` -> `FlujoVista[]` (últimos 50, más recientes primero).
- `GET /redaccion/:flujoId` -> `FlujoVista & { borradores: [{ id, version, estado, riesgo }] }` (de la versión más antigua a la más reciente).

**`GET /api/casos/:casoId/borradores`** -> `BorradorResumen[]` (más reciente primero): `{ id, flujoId, version, estado: 'borrador'|'aprobado'|'descartado', tipoEscrito, riesgo: 'bajo'|'medio'|'alto'|null, editado: boolean, citasNoVerificadas: number (no_verificada + derogada), createdAt, aprobadoEn }`.

**`GET /api/casos/:casoId/borradores/:id`** -> `BorradorVista` = `BorradorResumen` más:
- `casoId`;
- `contenido: { titulo, secciones: [{titulo, contenido}], petitorio: string[], citas: [{norma, articulo}] }` (salida del Redactor, rehidratada);
- `texto: string` (texto editable actual: el del abogado si hay edición; si no, el del Redactor rehidratado con el formato `# Título`, `## Sección` y el petitorio como lista `- `);
- `informeContraparte: { argumentos, excepciones, pruebasContrarias, debilidades } | null`;
- `evaluacionJuez: { puntuaciones: { requisitosFormales (0-20), fundamentoNormativo (0-25), coherencia (0-15), interesSuperior (0-15), prueba (0-15), claridad (0-10) }, hallazgosCriticos: string[], correccionesObligatorias: string[], riesgo } | null`;
- `citas: [{ cita: 'Art. 210 de la Ley 603', norma, articulo, estado: 'verificada'|'no_verificada'|'derogada', motivo: string|null, fuente: string|null }]`;
- `advertencias: string[]` (seudónimo no enviado; citas sin verificar o derogadas);
- `versiones: [{ id, version, estado, riesgo, editado, createdAt }]` (todas las del flujo, de la más antigua a la más reciente);
- `updatedAt`.

**`PUT .../borradores/:id`** `{ contenidoEditado: string(1..100000) }` -> 200 `BorradorVista` de la **versión nueva** (la editada no cambia; hereda informe y evaluación y recalcula las citas). 409 si no es `borrador` o su flujo sigue en curso (`codigo: 'flujo_en_curso'`).
**`POST .../aprobar`** `{ aceptarCitasNoVerificadas?: boolean }` -> 200 `BorradorVista`. 409 `{ codigo: 'citas_no_verificadas', cantidad }` si hay citas `no_verificada` o `derogada` y no se aceptan (**desviación del plan:** el plan solo nombra `no_verificada`; las derogadas exigen la misma confirmación); 409 si ya está aprobado o descartado o el flujo sigue en curso.
**`POST .../descartar`** -> 200 `BorradorVista`; 409 si no es `borrador`.
**`GET .../docx`** -> archivo `borrador-v<N>.docx` (`Content-Disposition: attachment`, `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`).

### DOCX
`docx.ts`: ZIP armado a mano (`zlib.deflateRawSync`, CRC32 propio, directorio central; fecha fija, salida determinista) con `[Content_Types].xml`, `_rels/.rels` y `word/document.xml`. Un párrafo por línea; las líneas `# ` y `## ` en negrita; texto escapado para XML y sin caracteres de control. Máximo 300.000 caracteres.

### Auditoría (`ia_auditoria.resultado`, sin contenido, con `referencia_id`)
`crear_flujo`, `ver_borrador`, `editar_borrador`, `aprobar_borrador`, `descartar_borrador` y `descargar_docx` (`agente = 'redactor'`), más los bloqueos de la guardia al crear un flujo y las tres tareas de cada paso como cualquier tarea de IA.

### Proveedor falso
`salida-redaccion-falsa.ts`: el Redactor arma Hechos (primeras 3 oraciones de los documentos, con seudónimos) y Fundamentos (cita cada artículo recuperado más «Art. 999 de la Ley 603»); en vueltas añade «Correcciones atendidas». La Contraparte menciona el primer `[PERSONA_n]`. El Juez exige correcciones en la vuelta 0 y no en la 1 (riesgo medio y bajo). Escenario nuevo `exigente`: el juez siempre exige (riesgo alto), para probar el tope de 2 correcciones; `inventa` añade `[PERSONA_999999]` al Redactor.

### Verificación
`node scripts/crud-check-redaccion.js [--sin-retoma]` (necesita la migración, el backend, `docker` y `npm run build`) cubre todo lo de la sección anterior. Regresión: el resto de `crud-check-*` y `crud-check.js`.

## Ajustes de la auditoría de seguridad y la revisión de código
Estado: migración 009 aplicada a la base local (incluido el índice nuevo) y `crud-check-redaccion.js` y toda la regresión en verde.

### M1. El abogado revisa las instrucciones anonimizadas antes de enviarlas
- **`POST /api/casos/:casoId/redaccion/instrucciones/previsualizar`** `{ instrucciones: string(1..2000) }` -> **200** `{ textoAnonimo: string, riesgos: [{ categoria, inicio, fin }], huella: string }`.
  - Las posiciones son sobre `textoAnonimo` y nunca llevan el valor.
  - Con riesgos también responde 200 (para que el abogado los vea); el `POST /redaccion` con ese texto da 422.
  - `huella` = HMAC-SHA256 en hexadecimal (64 caracteres) de `<casoId>\n<textoAnonimo>`, con una clave derivada de `ANONIMIZACION_CLAVE` (HMAC de la clave con una etiqueta fija; sin variable nueva). Es estable para el mismo texto anónimo y distinta para otro texto o para otro caso.
  - No guarda nada. Mismo alcance por abogado (404 a lo ajeno) y 404 si el caso es una admisión. `no-store`. 400 si falta el texto, pasa de 2000 o trae campos desconocidos.
- **`POST /redaccion`** acepta `instruccionesHuella` (64 caracteres hexadecimales), **obligatorio si vienen `instrucciones`** (400 si falta o tiene mala forma). El servidor vuelve a anonimizar las instrucciones y compara la huella en tiempo constante. El orden de errores es: validación (400), riesgo residual (422), huella (409). Si no coincide (el texto cambió, o cambió el mapa del caso por un documento nuevo):
  **409** `{ statusCode: 409, error: "Conflict", message, codigo: "instrucciones_cambiaron" }`. El frontend debe volver a pedir la vista previa y mostrarla.

### M2. Los flujos no se quedan `en_curso` para siempre
- `retomar()` protege cada flujo con su propio `try/catch` (un fallo no frena a los demás) y solo registra con `warn` el id de la tarea.
- Una tarea `completada` con `resultado` nulo deja el flujo `fallido` con `error_proveedor`.
- Barrido en la misma revisión de 30 s: un flujo `en_curso` cuyo `updated_at` supera 9 veces el tope total de una tarea (`TOPE_FLUJO_SIN_AVANCE_MS` = 9 x 120 s = 18 min) pasa a `fallido` con `tiempo_agotado` (se registra el id en un `warn`).

### B1. Escáner del texto compuesto
- Solo se sustituyen por «cita» las citas cuya **norma está en el corpus** (la cola consulta `NormasService.normas()` y usa la misma comparación de nombres que el verificador). Las demás se escanean como cualquier texto.
- La rama «Código» del patrón de citas es una lista cerrada: Familias (con o sin «de las»), Niña Niño y Adolescente, Civil, Procesal Civil, Penal, Procesal Penal y Trabajo. Un «Código …» fuera de la lista no se reconoce como cita.

### B2. El DOCX no se trunca en silencio
`docx.ts` ya no corta el texto. Si supera 300.000 caracteres, `GET .../docx` responde **413** `{ codigo: 'texto_demasiado_largo' }`. El esquema del Redactor se acotó para que un borrador entero quepa: título 300; hasta 20 secciones (título 200, contenido 8000); hasta 20 peticiones de 1500. Máximo aproximado 195.000 caracteres más el formato. La edición del abogado está limitada a 100.000.

### B3. Aprobar y descartar
- `aprobar` va en una transacción con el mismo `pg_advisory_xact_lock('ia_borradores:<flujoId>')` que usa `editar`; vuelve a comprobar el estado del borrador y del flujo dentro del candado.
- Una sola versión aprobada por flujo: **409** `{ statusCode, error, message, codigo: 'ya_hay_aprobada' }`. Además, índice único parcial `ux_ia_borradores_aprobado_flujo ON ia_borradores(flujo_id) WHERE estado = 'aprobado'` en `009_redaccion.sql` y `database.sql` (idempotente) y aplicado a la base local.
- `descartar` llama a `comprobarEditable` (409 si el borrador no es `borrador` o su flujo sigue en curso).

### B4. Límite del cuerpo JSON
`main.ts`: `app.useBodyParser('json', { limit: '512kb' })` (con `NestExpressApplication`). Un cuerpo mayor responde 413. La edición más larga posible (100.000 caracteres) cabe de sobra.

### Revisión de código
`verificarCitas` se ejecuta antes de tomar el `FOR UPDATE` del flujo (`OrquestadorService.avanzar` la calcula primero y la pasa a `cerrarVuelta`).

### Correcciones de la primera ejecución del script
- `aceptarCitasNoVerificadas: "si"` pasaba el `@IsBoolean` porque la conversión implícita del pipe lo convertía en `true`: el DTO conserva ahora el valor original (`@Transform`) y lo rechaza con 400.
- El orquestador ya no menciona el texto editado (ni siquiera con `contenidoEditado: null`): usa el valor por defecto de la columna.
- La entidad lleva junto a la columna el comentario «NUNCA se envía a la IA».
- `crud-check-ia.js` espera ahora la columna `referencia_id` (un id, sin contenido) en `ia_auditoria`.
