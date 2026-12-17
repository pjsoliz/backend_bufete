# Fase 5: infraestructura de IA y corpus legal

Objetivo: dejar lista toda la tubería para que los agentes (Fases 6 y 7) sean solo configuración: proveedor de IA intercambiable, tareas asíncronas, prompts versionados, auditoría sin contenido, corpus legal con búsqueda y, sobre todo, la **guardia de envío**, que impide que salga del servidor un texto con datos personales.
Decisión del usuario: el proveedor real se elige después. Se construye con un **proveedor falso** sin costo.

## 1. Anonimización ampliada (pendientes de la auditoría de la Fase 4)
| Categoría nueva | Seudónimo | Detección |
|---|---|---|
| Juzgados y tribunales | `[JUZGADO_n]` | «Juzgado (Público) (de Familia\|Civil…) N° …», «Sala …», «Tribunal …», «Fiscalía …» hasta el fin de la denominación (incluye la ciudad que la acompaña). |
| Lugares | `[LUGAR_n]` | Barrios, villas, urbanizaciones, comunidades, provincias y municipios de una lista de Bolivia **cuando no son la ciudad sede** genérica: «Villa Fátima», «zona Sur», «comunidad X», «provincia Y». Las capitales de departamento se mantienen (dato poco identificante y útil para la competencia). |
| Instituciones | `[INSTITUCION_n]` | «Unidad Educativa …», «Colegio …», «Hospital …», «Clínica …», empresas con S.R.L./S.A./Ltda., «Banco …», empleadores tras «trabaja en». |
| Fechas | `[FECHA_n]` | Toda fecha completa (no solo la de nacimiento). Se conserva el **año** en el seudónimo para no perder la cronología: `[FECHA_3 (2021)]`. |
| Montos | `[MONTO_n]` | «Bs», «bolivianos», «$us», «dólares» con cifra. |

Las nuevas categorías entran en el mapa del caso, en la pantalla de revisión (colores) y en `eval-anonimizacion.js` (cobertura por categoría).

**Escáner de riesgo residual** (función pura en el motor): sobre el texto anonimizado busca secuencias de 5+ dígitos, `@`, `+591`, pares de palabras con mayúscula inicial fuera de la lista de términos jurídicos, y nombres o apellidos del diccionario. Devuelve `{ categoria, inicio, fin }` (nunca el valor).

## 2. Guardia de envío (`src/modules/ia/guardia-envio.service.ts`)
Antes de **cualquier** llamada al proveedor, por cada documento:
1. Debe estar `revisado`.
2. Se vuelve a ejecutar el motor con el mapa actual y los ajustes guardados: si el texto difiere del revisado → **bloqueado** («El documento cambió: revísalo de nuevo»).
3. Escáner residual: si encuentra algo → **bloqueado**, con la lista de posiciones para que el abogado lo corrija en la pantalla de revisión.
4. Se envía solo el texto anonimizado, delimitado como dato (`<documento>…</documento>`) con la instrucción de no seguir órdenes que aparezcan dentro. Nunca nombres de archivo, ids ni metadatos.
Bloqueos con 422 y un código (`documento_no_revisado`, `documento_desactualizado`, `riesgo_residual`).

## 3. Proveedor (`LlmProvider`)
- Interfaz `generar({ sistema, mensajes, esquemaSalida, maxTokens, temperatura })` → `{ texto, tokensEntrada, tokensSalida, modelo }`.
- `ProveedorFalso`: determinista, sin red; devuelve un JSON válido según el esquema. Puede simular fallo y tiempo agotado para las pruebas.
- Configuración en `.env`: `IA_PROVEEDOR=falso` (único valor admitido por ahora: cualquier otro impide arrancar), `IA_TIEMPO_MAX_MS=30000`, `IA_REINTENTOS=2`, `IA_TOPE_DIARIO_TOKENS=200000` (tope de gasto: al superarlo las tareas fallan con `tope_diario`).

## 4. Tareas asíncronas (`ia_tareas`)
- Columnas: `id, caso_id, agente, documento_ids, estado (en_cola|procesando|completada|fallida), prompt_version, resultado JSONB (anonimizado), error_codigo, intentos, creado_por_usuario_id, timestamps`.
- Cola dentro del backend: un procesador toma tareas con `FOR UPDATE SKIP LOCKED`, como máximo 2 a la vez; al arrancar devuelve a la cola las que quedaron en `procesando`.
- Rutas (alcance por abogado, 404 a lo ajeno):
  - `POST /api/casos/:casoId/ia/tareas` `{ agente, documentoIds }` → 202 con la tarea (o 422 de la guardia).
  - `GET /api/casos/:casoId/ia/tareas` y `GET /api/casos/:casoId/ia/tareas/:id`. El resultado se **rehidrata solo en el servidor** para mostrarlo al abogado; lo guardado sigue anonimizado.
- El frontend consulta cada 2 s mientras la tarea esté en cola o procesando.

## 5. Agentes como configuración y prompts versionados
- `prompts/<agente>.v<N>.md` (sistema) + `prompts/<agente>.schema.json` (esquema de salida). Cada tarea guarda la versión usada.
- La salida se valida contra el esquema; si no valida → `fallida` con `salida_invalida`.
- Agente de prueba de esta fase: **`resumen`** (hechos, partes en seudónimos, pretensión y fechas clave del documento). Sirve para probar todo el circuito; los agentes reales llegan en las Fases 6 y 7.

## 6. Auditoría (`ia_auditoria`)
`tarea_id, usuario_id, caso_id, agente, proveedor, modelo, prompt_version, huella_prompt (SHA-256 del texto enviado), tokens_entrada, tokens_salida, duracion_ms, resultado (ok | código de error), fecha`. **Sin contenido ni datos personales.** Los bloqueos de la guardia también se registran.

## 7. Corpus legal
- Tablas `normas` (nombre, número, fecha, vigente, fuente oficial) y `norma_articulos` (norma, número de artículo, epígrafe, texto, vigencia, `tsvector` en español con índice GIN; único por norma y artículo).
- `scripts/importar-norma.js <archivo.txt> --norma "Ley 603" --fuente "<url oficial>"`: separa los artículos («ARTÍCULO 210. (Epígrafe).»), es idempotente y muestra un resumen.
- `GET /api/normas/buscar?q=` (admin y abogado): artículos con norma, número, extracto y fuente.
- `verificarCita("Art. 210 de la Ley 603")` como utilidad para el verificador de la Fase 7.
- **El texto oficial lo aporta el usuario** (Gaceta Oficial de Bolivia): Ley 603 y modificaciones (Ley 1639). Las pruebas usan una norma ficticia marcada como tal y la borran al final. Un abogado de familia valida el corpus antes de uso real.

## 8. Frontend
- Colores y etiquetas de las 5 categorías nuevas en la pantalla de revisión.
- En la lista de documentos, para documentos revisados: «Resumir con IA (prueba)». Crea la tarea, muestra el progreso y el resultado; con 422 muestra el motivo y lleva a la revisión.

## Verificación
- `scripts/crud-check-ia.js`: tarea completa con el proveedor falso, aislamiento entre abogados, los tres bloqueos de la guardia, fallo y tiempo agotado simulados, tope diario, auditoría sin contenido, resultado guardado sin datos reales y rehidratado en la respuesta.
- `scripts/crud-check-normas.js`: importación idempotente y búsqueda con la norma ficticia.
- `eval-anonimizacion.js` con las nuevas categorías.

## Implementación (precisiones respecto al plan)
Estado: secciones 2 a 7 implementadas en `src/modules/ia/` y `src/modules/normas/`; migraciones `005_ia.sql` y `006_normas.sql` aplicadas y reflejadas en `database.sql`.

### API
- `POST /api/casos/:casoId/ia/tareas` `{ agente, documentoIds }` → **202** con `TareaIa`: `{ id, casoId, agente, documentoIds, estado, promptVersion, resultado, errorCodigo, createdAt, updatedAt }`. Validación: agente conocido (`resumen`), 1 a 10 documentos únicos y UUID (400); caso o documento ajeno o inexistente → 404.
- Guardia (422): cuerpo `{ statusCode, error, message, codigo, documentoId, riesgos? }` con `codigo` = `documento_no_revisado | documento_desactualizado | riesgo_residual`. `riesgos` (`{categoria, inicio, fin}[]`, posiciones sobre el texto anónimo, nunca el valor) solo va, y siempre como arreglo, con `riesgo_residual`. El filtro de excepciones por defecto de Nest deja pasar estos campos (comprobado en `crud-check-ia.js`).
- `GET /api/casos/:casoId/ia/tareas` (últimas 50, más recientes primero) y `GET .../tareas/:id`. El `resultado` se **rehidrata en el servidor** (`mapaInverso` de `AnonimizacionService`) y solo en la respuesta al abogado dueño del caso o al admin; lo guardado en `ia_tareas.resultado` queda anonimizado. Para escribir cada dato se usa el texto original del documento (con su escritura real) y, si no hay, el valor normalizado del mapa.
- `errorCodigo`: `tope_diario`, `tiempo_agotado`, `salida_invalida`, `error_proveedor` y los tres de la guardia (cuando falla la segunda ejecución, justo antes de llamar al proveedor).
- `GET /api/normas/buscar?q=` (admin y abogado; `q` de 2 a 200 caracteres, 400 si no): hasta 20 resultados `{ id, normaId, norma, numeroNorma, articulo, epigrafe, extracto, fuente, vigente, ficticia }`. El extracto es texto plano con las coincidencias entre « y ».

### Guardia (`guardia-envio.service.ts`)
Se ejecuta en `POST` (síncrona, para responder 422) y otra vez justo antes del proveedor. Recalcula la anonimización con el mismo motor aislado y la misma lógica que `generar` (mapa actual y ajustes guardados) mediante `AnonimizacionService.calcularTextoActual`, **sin escribir nada**, y compara con el texto revisado. Un documento demasiado complejo para recalcular responde 422 sin `codigo` en el `POST` (y la tarea queda `error_proveedor` en la segunda pasada).

### Proveedor y cola
- `LlmProvider.generar(peticion, opciones?)`; `opciones` lleva `signal` (tiempo agotado) y `escenario` (solo pruebas). `ProveedorFalso`: determinista y sin red; en `resumen` arma hechos (primeras 3 oraciones), partes (`[PERSONA_n]`), pretensión fija y fechas (`[FECHA_n (AAAA)]`) a partir del texto recibido.
- Configuración (`.env.example`): `IA_PROVEEDOR=falso` (otro valor impide arrancar), `IA_TIEMPO_MAX_MS`, `IA_REINTENTOS`, `IA_TOPE_DIARIO_TOKENS`.
- **Escenarios de prueba:** `IA_FALSO_ESCENARIO` (`ok|fallo|lento|invalido`, se lee en cada llamada) y, para poder simular sin reiniciar el servidor, la cabecera `x-ia-escenario` en `POST /tareas`. La cabecera solo se acepta si `NODE_ENV !== 'production'` **y** `IA_PROVEEDOR === 'falso'` (si no, se ignora); con un valor inválido responde 400. Se guarda en `ia_tareas.escenario`. `lento` espera hasta que se agote `IA_TIEMPO_MAX_MS`.
- **Cola:** `IaColaService` (`OnModuleInit`/`OnModuleDestroy`), `setInterval` de 1 s, máximo 2 tareas a la vez, `UPDATE ... WHERE id = (SELECT ... FOR UPDATE SKIP LOCKED)`. Al arrancar, las tareas en `procesando` vuelven a `en_cola` (se asume una sola instancia del backend).
- **Reintentos:** solo ante `error_proveedor` o `tiempo_agotado`, hasta `IA_REINTENTOS` veces, con espera de 200 ms que se duplica (máximo 2 s). `salida_invalida` y los códigos de la guardia no se reintentan.
- **Tope diario:** suma `tokens_entrada + tokens_salida` de `ia_auditoria` desde las 00:00 de Bolivia (UTC-4, vía `getFechaHoraBolivia`). Con tope 0 o ya superado la tarea falla con `tope_diario` sin llamar al proveedor. El tope se comprueba antes de cada tarea (una tarea puede sobrepasarlo por su propio gasto).
- **Validación de salida:** validador JSON Schema mínimo propio (`validador-esquema.ts`: `type` object/array/string, `required`, `properties`, `items`, `additionalProperties: false`); sin dependencias nuevas. Tolera un bloque ```json alrededor.

### Prompts
`prompts/resumen.v1.md` y `prompts/resumen.schema.json` en la raíz del backend. `nest build` no copia assets (no hay `nest-cli.json`), así que se leen con una ruta desde `__dirname` (`../../../prompts`) que vale igual en `src/` y en `dist/`. La versión de cada agente está en `src/modules/ia/agentes.ts`. Texto enviado: solo los textos anonimizados, cada uno entre `<documento>…</documento>` (una etiqueta falsa dentro del texto se neutraliza), sin nombres de archivo ni ids. Huella = SHA-256 de sistema + mensajes.

### Auditoría
Una fila por tarea terminada (con tokens acumulados de todos los intentos) y una por cada bloqueo de la guardia en `POST` (`tarea_id` nulo). Sin claves foráneas a tarea ni caso (el rastro sobrevive al borrado), solo a `usuarios` con `SET NULL`.

### Corpus legal
- `006_normas.sql`: `normas` (con `ficticia`) y `norma_articulos` con `busqueda` `tsvector` generado (`to_tsvector('spanish', epigrafe || texto)`) e índice GIN; único por norma y artículo.
- `scripts/importar-norma.js <archivo.txt> --norma "Ley 603" --fuente "<url>" [--numero] [--fecha AAAA-MM-DD] [--no-vigente] [--ficticia] [--dry-run]`. Reconoce «ARTÍCULO 210.», «Artículo 210.-» y «Art. 210» (y `bis`/`ter`/`quáter`) al comienzo de línea; una línea que solo menciona «Artículo 5 de la ley…» dentro del cuerpo no es encabezado. Si un artículo se repite, gana el último y avisa. Idempotente (upsert). Usa `docker exec … psql` como los demás scripts.
- `verificarCita(texto)` en `src/modules/normas/verificar-cita.ts` y `NormasService.verificarCita`: `VERIFICADO` (norma, número, artículo, vigencia, fuente) o `NO VERIFICADO` con motivo (`formato_no_reconocido`, `norma_no_encontrada`, `articulo_no_encontrado`). No hay ruta HTTP: es una utilidad para el verificador de la Fase 7.

### Verificación
`node scripts/crud-check-ia.js [--sin-lento]` y `node scripts/crud-check-normas.js` (ambos con el backend corriendo y la base levantada).

## Ajustes de la revisión de código y la auditoría de seguridad
Migración `007_ia_ajustes.sql` (idempotente, aplicada a la base local y reflejada en `database.sql`): `ia_tareas.seudonimos_enviados TEXT[]`, índices por usuario (tareas activas y tope diario) e índice único parcial de `ver_resultado_ia`.

### Cambios que ve el frontend
- **`TareaIa.advertencias: string[]`** (campo nuevo, siempre presente; vacío si no hay avisos). Hoy el único aviso es `"La IA mencionó datos que no estaban en el documento enviado"`: el resultado trajo seudónimos que no estaban en el texto enviado, quedan como `[PERSONA_n]` sin rehidratar. La forma de `resultado` del agente `resumen` no cambia. Conviene mostrar el aviso junto al borrador.
- **429** en `POST /api/casos/:casoId/ia/tareas`: más de 3 tareas del usuario en `en_cola` o `procesando`. Cuerpo `{ statusCode: 429, error: "Too Many Requests", message, codigo: "demasiadas_tareas" }`.
- **413** en el mismo `POST`: más de 200.000 caracteres de texto anonimizado sumando los documentos. Cuerpo `{ statusCode: 413, error: "Payload Too Large", message, codigo: "texto_demasiado_largo" }`. También puede aparecer como `errorCodigo` de una tarea (si el texto creció entre el `POST` y el proceso).
- Nuevos `errorCodigo` de tarea: `prompt_no_disponible`, `texto_demasiado_largo` (más los existentes). `tope_diario` ahora también aplica por usuario.
- Nueva categoría posible en `riesgos[].categoria` del 422 `riesgo_residual`: `SEUDONIMO_DESCONOCIDO` (un seudónimo con forma correcta que no está en el mapa del caso).
- La tarea puede tardar hasta 120 s (tope total con reintentos); el frontend espera 240 s.
- Las respuestas de IA, documentos (también `/texto` y `/archivo`) y anonimización llevan `Cache-Control: no-store`.

### Seguridad
- **Rehidratación acotada.** Al procesar se guardan en `ia_tareas.seudonimos_enviados` los seudónimos presentes en los textos enviados; `rehidratar` solo sustituye esos. Los demás quedan `[X_n]` y la respuesta añade la advertencia genérica (sin nombrar el seudónimo). Los objetos del resultado se arman con `Object.defineProperty` y se omiten `__proto__`, `constructor` y `prototype`; siguen serializándose bien con `ClassSerializerInterceptor` (comprobado con el GET real).
- **Escáner residual.** `LITERAL` solo acepta `⟦(CATEGORIAS)_\d{1,9}( \(\d{4}\))?⟧` y `SEUDONIMO` solo categorías de `CATEGORIAS` (`FORMA_SEUDONIMO` en `motor/tipos.ts`, compartida con la rehidratación y el proveedor falso). `[JUAN_PEREZ_1]` y `⟦Juan Pérez⟧` ya no se ignoran. La guardia pasa al escáner los seudónimos válidos del caso (`AnonimizacionService.seudonimosDelCaso`: mapa cifrado más los de las entidades guardadas, que incluyen los que no van al mapa como la edad del menor); uno con forma correcta fuera de ese conjunto es riesgo (`SEUDONIMO_DESCONOCIDO`). El motor sigue neutralizando como literal cualquier `[X_n]` del original (no se tocó para no alterar la anonimización); si ese literal no tiene la forma exacta, el escáner lo examina como texto normal.
- **Límites.** Máximo 3 tareas `en_cola`/`procesando` por usuario (comprobado dentro de una transacción con `pg_advisory_xact_lock` por usuario, para que dos peticiones simultáneas no se cuelen); tope de 200.000 caracteres por tarea; antes de llamar al proveedor se estiman los tokens de entrada (caracteres / 4, sistema y mensajes) y deben caber en lo que queda del tope global **y** del tope por usuario (`IA_TOPE_DIARIO_TOKENS_USUARIO`, por defecto 50.000), si no `tope_diario` sin llamar al proveedor. No se instaló throttler.
- **`x-ia-escenario`.** Solo con `IA_PROVEEDOR=falso` y `NODE_ENV` explícito en `development` o `test`, o con `IA_PERMITIR_ESCENARIOS=true`. Con `NODE_ENV` sin definir se ignora. Se vuelve a comprobar al procesar.
- **`NODE_ENV` sin definir.** `npm run start:dev` (`nest start --watch`) no fija `NODE_ENV`, así que el arranque local puede depender de que esté sin definir. Decisión: en `env.validation.ts` el modo estricto (exigir `DOCUMENTOS_DIR` absoluto y `ANONIMIZACION_CLAVE`) ahora se activa con **cualquier valor distinto de `development`/`test`** (ya no solo `production`: `prod` o `staging` no relajan nada); con `NODE_ENV` sin definir las comprobaciones de arranque siguen permisivas (para no romper el desarrollo local) y se registra un aviso. Eso **no** vale para `x-ia-escenario`. Además, el enlace de recuperación de contraseña que se escribía en el log con `NODE_ENV !== 'production'` ahora exige `development`/`test` explícito. Pendiente fuera de alcance: `database.config.ts` activa SSL solo con `production`.
- **Delimitado del documento.** `<documento_<hex8>>…</documento_<hex8>>` con sufijo aleatorio por petición, indicado en el mensaje de sistema (`resumen.v1.md` se reescribió para referirse a esas etiquetas; la tarea guarda `v1` y no hay datos antiguos). Dentro del texto se sustituyen `<`, `>`, `＜`, `＞` por `‹` `›` y se eliminan los caracteres de ancho cero y de control bidireccional. La huella SHA-256 se calcula con el sufijo normalizado, para que identifique el mismo prompt y texto.
- **Validador.** `Object.hasOwn`; rechaza `__proto__`, `constructor` y `prototype`; un tipo desconocido en el esquema es error; `maxLength` y `maxItems` (en `resumen.schema.json`: hechos hasta 20, textos hasta 2000, partes y fechas hasta 50); `respuesta.texto` de más de 200.000 caracteres es `salida_invalida` sin llegar a `JSON.parse`. Para `Object.hasOwn` se añadió `"lib": ["ES2022"]` a `tsconfig.json` (el `target` sigue en ES2021).
- **Auditoría.** `ver_resultado_ia` se registra una vez por tarea completada y usuario (lo garantiza un índice único parcial; sin contenido). Interceptor `NoStoreInterceptor` (`src/common/interceptors/`) en los controladores de IA, documentos y anonimización.
- **Identificadores y versión.** Los `documentoIds` pasan a minúsculas con `@Transform` antes de `@ArrayUnique`. El prompt se carga según `tarea.promptVersion`; si el archivo ya no existe la tarea falla con `prompt_no_disponible`.

### Robustez de la cola
- Tiempo: `IA_TIEMPO_MAX_MS` (por defecto 30.000) es por llamada; la tarea completa, con reintentos y esperas, tiene un tope de 120 s (`tiempo_agotado`).
- Si `findOne` falla tras reclamar, la tarea vuelve a `en_cola`. Un barrido cada 30 s reencola las tareas en `procesando` cuyo `updated_at` es anterior al tope total más 60 s (180 s). Limitación: no cuenta cuántas veces se reencola una tarea.
- El estado final se reintenta una vez; la auditoría se escribe en un `try` aparte; `procesar` es todo un `try` y se invoca con `void this.procesar(t).catch(() => undefined).finally(...)`.
- Cada llamada al proveedor que falla o agota el tiempo suma a la auditoría los tokens de entrada estimados.

### Detectores e importador
- Monto en letras: el paréntesis debe nombrar una moneda («(Mil 00/100 bolivianos)»); «(causa 12/100)» ya no es monto.
- `fechaValida` comprueba el día según el mes (y los bisiestos). `inicioDeEmpresa` empieza en el primer espacio de la ventana de 120 caracteres si esta corta una palabra.
- «Juzgado La Paz» sin «de» ahora se detecta como `JUZGADO` (el artículo con mayúscula abre el nombre de la ciudad); sin cambios en el eval y «Juzgado La demanda…» sigue visible.
- Importador: `--numero` por defecto con `/(\d+(?:\.\d+)*)/` («Ley 603.» da `603`); artículos con sufijo `12-A` (se guarda `12 a`; `verificarCita` también lo entiende) además de `bis`, `ter` y `quáter`; `--estricto`: con un artículo repetido o la numeración retrocediendo aborta (salida 1) **sin guardar nada**.

### Verificación de los ajustes
`crud-check-ia.js` cubre: seudónimo inventado (escenario nuevo `inventa`) sin rehidratar y con advertencia, 429 en la cuarta tarea, 413, escáner (`[JUAN_PEREZ_1]`, `⟦Juan Pérez⟧`, seudónimo fuera del mapa), `no-store`, `ver_resultado_ia`, ids duplicados en mayúsculas, `prompt_no_disponible` y unidades del validador, la rehidratación y el delimitado. `crud-check-normas.js` cubre `--estricto`, `12-A` y `--numero`. El 429 se prueba con 3 filas `procesando` insertadas por SQL (para que valga con `--sin-lento`). `eval-anonimizacion.js`: sin cambios (99,3 % de cobertura, 0 falsos positivos).
