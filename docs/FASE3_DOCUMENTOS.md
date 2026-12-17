# Fase 3: documentos del caso (contrato)

Objetivo: el abogado sube PDF, DOCX o TXT a un caso suyo; el sistema guarda el archivo fuera del repositorio, extrae el texto y lo deja listo para la anonimización (Fase 4). Nada sale del servidor.

## Datos
Tabla existente `caso_documentos` + migración `migrations/003_documentos.sql` (idempotente, reflejada en `database.sql`):
- `tamano_bytes INTEGER`, `hash_sha256 VARCHAR(64)`, `caracteres INTEGER`
- `estado_texto VARCHAR(20) NOT NULL DEFAULT 'pendiente'` con CHECK en `pendiente | extraido | sin_texto | error`
- índice único `(caso_id, hash_sha256)`: el mismo archivo no se sube dos veces al mismo caso.

`ruta_archivo` guarda una clave relativa `<casoId>/<uuid>.<ext>`; el nombre original **nunca** forma parte de la ruta.

## Almacenamiento
- Carpeta: variable `DOCUMENTOS_DIR`; por defecto `almacenamiento/documentos` hermana del repo backend (se calcula desde `__dirname`, no desde el directorio de trabajo; ignorada en Git). Con `NODE_ENV=production`, `DOCUMENTOS_DIR` es obligatorio y absoluto: si falta, el arranque falla con un mensaje claro.
- Tipos permitidos (extensión + MIME + firma del contenido): `.pdf` (`%PDF-`), `.docx` (ZIP `PK\x03\x04`), `.txt` (UTF-8 válido). El MIME se compara sin parámetros (`text/plain; charset=utf-8` vale) y se acepta además `application/octet-stream` o vacío; la firma del contenido sigue siendo obligatoria. Máximo **15 MB**, un archivo por petición. Multer: `files 1, fields 2, fieldSize 100, parts 3, headerPairs 20`.

**DOCX:** antes de extraer se lee el directorio central del ZIP sin descomprimir. Responde 400 si la suma de tamaños descomprimidos supera 50 MB, si la proporción descomprimido/archivo supera 100:1, si hay más de 5000 partes o si faltan `[Content_Types].xml` o `word/document.xml` (un ZIP cualquiera renombrado a `.docx` se rechaza).

## Extracción de texto
PDF con `pdf-parse` (máximo 300 páginas), DOCX con `mammoth`, TXT como UTF-8 (sin BOM). Texto vacío → `sin_texto` (PDF escaneado; el OCR es una fase posterior). Fallo → `error`, el documento se conserva y la petición responde 201.

La extracción corre aislada en un `worker_threads.Worker` (`extraccion.worker.ts`, compilado a `dist`) con `resourceLimits.maxOldGenerationSizeMb = 256` y límite de **30 s** (`terminate()`); si falla, se agota el tiempo o el worker muere, el estado es `error`. Semáforo: como máximo **2 extracciones a la vez**, las demás esperan. El worker sustituye `@napi-rs/canvas` por stubs mínimos (`bloquear-canvas.ts`): el addon nativo provocaba un fallo de segmentación que cerraba todo el proceso al terminar el hilo. No actualizar `pdf-parse` sin volver a probar esto.

## API (`/api/casos/:casoId/documentos`, roles `admin` y `abogado`, alcance por abogado)
| Método | Ruta | Respuesta |
|---|---|---|
| POST | `/` multipart: `archivo`, `tipoDocumento?` | 201 `DocumentoResumen` · 400 tipo/firma inválidos · 409 duplicado · 413 > 15 MB |
| GET | `/` | `DocumentoResumen[]` (recientes primero) |
| GET | `/:documentoId/texto` | `{ id, estadoTexto, caracteres, texto }` |
| GET | `/:documentoId/archivo` | archivo, `Content-Disposition: attachment`, `X-Content-Type-Options: nosniff` |
| DELETE | `/:documentoId` | 200 `{ message }`; borra fila y archivo |

Caso o documento ajeno → 404. `tipoDocumento`: `demanda | contestacion | memorial | resolucion | sentencia | prueba | acta | otro` (por defecto `otro`).

`DocumentoResumen = { id, casoId, nombreArchivo, tipoDocumento, mimeType, tamanoBytes, estadoTexto, caracteres, createdAt, creadoPorUsuarioId }`.
**Nunca** se devuelven `rutaArchivo`, `hashSha256`, `textoExtraido` ni `textoAnonimizado` fuera de `/texto`; `GET /casos/:id` incluye `documentos` solo como `DocumentoResumen`.

## Trazabilidad
Subir y eliminar registran una actuación del caso (`tipo: 'documento'`) con descripción neutra («Documento (Demanda) agregado»; el nombre del archivo no se copia). Si guardar la actuación falla, se registra un `warn` con ids y la subida sigue en 201. Los registros (Logger) solo llevan ids, nunca nombres de archivo ni texto.

## Verificación
`scripts/crud-check-documentos.js`: subida TXT y PDF, extracción, duplicado 409, tipo falso 400, ZIP sin `word/document.xml` y zip bomb 400, `application/octet-stream` 201, tamaño 413, actuaciones sin nombre de archivo, aislamiento (B recibe 404 en todo), `GET /casos/:id` sin texto ni ruta, descarga, borrado y archivo eliminado del disco.
