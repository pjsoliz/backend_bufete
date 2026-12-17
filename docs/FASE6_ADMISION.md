# Fase 6: agente de admisión

Objetivo: el abogado sube el documento de un asunto nuevo y el sistema le propone los datos del cliente y del caso. **Nada se crea sin su confirmación.** El modo automático no existe.

## Diseño: la admisión es un caso en estado `admision`
Así se reutiliza todo lo construido (documentos, anonimización con mapa por caso, guardia, tareas de IA y auditoría) sin duplicar tablas.
- Migración `008_admision.sql`:
  - `casos.cliente_id` pasa a ser NULL con `CHECK (cliente_id IS NOT NULL OR estado = 'admision')`;
  - `'admision'` entra en los estados válidos;
  - código provisional `ADM-<8 hex>` (el definitivo `CASO-AAAA-NNNN` se asigna al confirmar).
- **Un caso `admision` no existe fuera de la admisión.** Se excluye de todos los listados y consultas existentes: casos, panel y estadísticas, reportes, citas, clientes y conteos. `GET /casos/:id` y `PATCH /casos/:id` responden 404.
- Las rutas por `casoId` de documentos, anonimización e IA sí lo aceptan, con el mismo alcance por abogado.
- La pantalla de revisión de la anonimización vuelve a la admisión, no al caso.

## Agente `admision` (`prompts/admision.v1.md` + `admision.schema.json`)
Entrada: los textos anonimizados y revisados de la admisión (guardia completa de la Fase 5). Salida JSON validada:

```
{ tipoProceso: string,            // divorcio | asistencia_familiar | guarda | filiacion | violencia | otro
  partes: [{ rol: string, nombre: string, telefono: string|null, correo: string|null }],  // seudónimos
  hechos: string[], pretension: string,
  fechasClave: [{ fecha, descripcion }],
  hijos: { cantidad: number|null, edades: string[] },
  bienes: string[], urgencia: 'baja'|'media'|'alta',
  juzgado: string|null, nurej: string|null,
  camposFaltantes: string[],
  confianza: { tipoProceso: number, partes: number, hechos: number } }   // 0..1
```

El validador de la Fase 5 se amplía con `number`, `null`, uniones de tipo (`["string","null"]`) y `enum`.
El proveedor falso genera esta salida de forma determinista a partir del texto anonimizado:
- tipo de proceso por palabras clave;
- partes a partir de `[PERSONA_n]`, con roles por orden de aparición y contacto según los `[TELEFONO_n]`/`[CORREO_n]` cercanos;
- hijos a partir de `[MENOR_n]`;
- faltantes calculados.

## API (`/api/admisiones`, roles `admin` y `abogado`, alcance por abogado)
| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/` | Crea la admisión (caso `admision`). `abogado`: él mismo. `admin`: `abogadoId` obligatorio. 201 `{ id, codigoProvisional, createdAt }` |
| GET | `/` | Sus admisiones en curso: id, fecha, número de documentos, estado de anonimización y de la última tarea |
| GET | `/:id` | Detalle, documentos (`DocumentoResumen`) y la última tarea `admision` |
| GET | `/:id/propuesta?parte=<índice>` | A partir de la última tarea `admision` completada, rehidratada **solo en el servidor**. Devuelve: `{ partes (con datos reales), parteCliente, cliente: { nombreCompleto, telefono, email }, caso: { titulo, descripcion, tipoProceso, areaDerechoId?, tipoCasoId?, juzgado, nurej, prioridad }, hechos, fechasClave, hijos, bienes, camposFaltantes, confianza, advertencias, duplicados }`. `duplicados` son los clientes **del abogado de la admisión** (también para el admin: no se mezclan los de otros abogados) que coinciden por teléfono, correo o nombre parecido (`id, nombreCompleto, telefono, email, motivo`). 409 si no hay tarea completada. |
| POST | `/:id/confirmar` | `{ cliente: { id } \| { nuevo: { nombreCompleto, telefono?, email? } }, caso: { titulo, descripcion?, areaDerechoId?, tipoCasoId?, prioridad?, juzgado?, nurej? } }`. En una transacción: crea o vincula el cliente (del mismo abogado), completa el caso, le da su código definitivo, `estado` inicial normal y `fecha_inicio` de hoy en Bolivia, y deja una actuación «Caso creado desde admisión». Devuelve el caso. |
| DELETE | `/:id` | Descarta la admisión: borra el caso, sus documentos y archivos (como borrar un caso). El borrado es atómico y condicional (`estado = 'admision'`): si `confirmar` ganó antes, responde 404 y no se borra nada. |

`areaDerechoId` y `tipoCasoId` se sugieren comparando `tipoProceso` con los nombres de los catálogos; si no hay coincidencia clara, quedan vacíos.
La auditoría registra `ver_propuesta_admision` y `confirmar_admision`, sin contenido.

## Pantalla (frontend)
Ruta `casos/admision` (lista de admisiones en curso + «Nueva admisión») y `casos/admision/:id` con pasos:
1. Subir documentos (reutiliza la sección de documentos).
2. Revisar la anonimización de cada documento. El botón lleva a la pantalla existente y esta vuelve aquí.
3. «Analizar con IA»: tarea `admision`, con progreso.
4. Propuesta: selector de qué parte es el cliente, formulario precargado de cliente y caso (editable), aviso de duplicados con «Usar este cliente», campos faltantes y confianza, y botón **«Confirmar y crear caso»** (con confirmación).
5. «Descartar admisión».
Aviso permanente: «Propuesta generada por IA (proveedor de prueba). Revisa cada dato antes de confirmar.»

## Verificación
`scripts/crud-check-admision.js`:
- flujo completo con un documento ficticio: propuesta correcta, datos reales solo en la respuesta del dueño, nada real en `ia_tareas` ni en `ia_auditoria`;
- confirmar crea un caso con código `CASO-…` y vincula los documentos;
- el borrador no aparece en `GET /casos`, reportes ni conteos;
- `GET /casos/:id` da 404 al borrador;
- aislamiento: B no ve, no confirma y no descarta lo de A; los duplicados no muestran clientes de otro abogado;
- confirmar con un cliente existente de otro abogado da 404;
- descartar borra los archivos; tras confirmar, `DELETE /admisiones/:id` da 404 y el caso, sus documentos y archivos siguen;
- la tarea `admision` completada no lleva `resultado` en `GET /casos/:id/ia/tareas[/:tareaId]` (solo `/propuesta`);
- el admin no ve duplicados de otros abogados; tipo de caso inactivo o de otra área en `confirmar`: 400.

Regresión de todos los crud-check.

## Implementación (precisiones respecto al plan)
Estado: backend implementado (`src/modules/admisiones/`, migración `008_admision.sql` aplicada a la base local y reflejada en `database.sql`, agente `admision` en `agentes.ts`, `prompts/admision.v1.md` y `admision.schema.json`). Verificación: `scripts/crud-check-admision.js` más la regresión de todos los `crud-check`.

### Esquema
- `casos.cliente_id` admite NULL y `casos_cliente_o_admision_check` exige `cliente_id IS NOT NULL OR estado = 'admision'`. No existía un CHECK de `casos.estado`, así que no se añadió uno (hay datos previos y el catálogo de estados vive en el código).
- La auditoría de la admisión va en `ia_auditoria.resultado` (`ver_propuesta_admision`, `confirmar_admision`; sin contenido, `agente = 'admision'`). `ia_auditoria` no tiene CHECK de acciones y `auditoria_documentos` no se usa para esto: no hubo que ampliar ninguna restricción.
- Código provisional `ADM-<8 hex>` generado en la aplicación; el definitivo sale de `CasosService.generarCodigoCaso` con el mismo reintento único (`asignarCodigoDefinitivo`, con un punto de guardado por intento para no abortar la transacción).

### Estado `admision` solo interno
`ESTADOS_CASO` (el que validan los DTO) **no** incluye `admision`; la constante interna es `ESTADO_ADMISION` en `src/common/utils/admision.ts`. Crear, actualizar, cambiar el estado o filtrar por `admision` desde la API de casos responde 400.

### Consultas que excluyen los borradores
`CasosService.findAll` (`caso.estado <> 'admision'`) y `findOne` (`estado: Not('admision')`; por él pasan `GET /casos/:id`, `PUT`, `PATCH /:id/estado`, `POST /:id/actuaciones`, `DELETE`, y el `create` que devuelve el caso, que dan 404 al borrador). `reasignarPendientes` y `asegurarSinPendientes` (clientes) excluyen `admision` de los casos abiertos. Sin cambios por no tocar casos: citas, reportes (cuentan citas), areas-derecho y tipos-caso (catálogos, no cuentan casos), clientes (todas sus consultas de casos filtran por `clienteId`, que en un borrador es NULL). No hay panel con conteos de casos.

### API (`/api/admisiones`, `Cache-Control: no-store`)
- `POST /` cuerpo `{ abogadoId? }` -> 201 `{ id, codigoProvisional, createdAt }`. Abogado: el del token (un `abogadoId` ajeno se ignora). Admin: `abogadoId` obligatorio (400), abogado inexistente 404, inactivo 400.
- `GET /` -> `[{ id, codigoProvisional, abogadoId, createdAt, numeroDocumentos, estadoAnonimizacion, ultimaTarea: { id, estado, errorCodigo } | null }]`, más recientes primero. `estadoAnonimizacion`: `sin_documentos | sin_anonimizar | borrador | revisado` (revisado = todos revisados).
- `GET /:id` -> `{ id, codigoProvisional, abogadoId, createdAt, documentos: DocumentoResumen[], estadoAnonimizacion, ultimaTarea: { id, estado, errorCodigo, promptVersion, documentoIds, createdAt, updatedAt } | null }`. La tarea **no lleva resultado**: la propuesta se pide a `/propuesta`; el progreso de la tarea se consulta con `GET /api/casos/:id/ia/tareas/:tareaId` (la admisión es un caso para las rutas de documentos, anonimización e IA).
- `GET /:id/propuesta?parte=<0..19>` -> `PropuestaAdmision`: `{ partes: [{ rol, nombre, telefono|null, correo|null }], parteCliente: number|null, cliente: { nombreCompleto, telefono|null, email|null }, caso: { titulo, descripcion, tipoProceso, areaDerechoId|null, tipoCasoId|null, juzgado|null, nurej|null, prioridad }, hechos: string[], fechasClave: [{ fecha, descripcion }], hijos: { cantidad: number|null, edades: string[] }, bienes: string[], camposFaltantes: string[], confianza: { tipoProceso, partes, hechos }, advertencias: string[], duplicados: [{ id, nombreCompleto, telefono, email, motivo: 'telefono'|'correo'|'nombre' }] }`. Sin `parte`, el cliente es la primera parte cuyo rol parece de quien consulta (demandante, solicitante, cliente, actor, denunciante) o, si no, la 0. `parte` fuera de rango (también si no hay partes) o no entera: 400. 409 con `codigo: 'sin_propuesta'` (no hay tarea completada) o `'propuesta_invalida'` (lo guardado ya no cumple el esquema). `advertencias`: la genérica de la Fase 5 (seudónimo no enviado) y «Algunos datos de la propuesta no se pudieron recuperar del documento…» si quedó algún `[X_n]`.
- `POST /:id/confirmar` `{ cliente: { id } | { nuevo: { nombreCompleto, telefono?, email? } }, caso: { titulo, descripcion?, areaDerechoId?, tipoCasoId?, prioridad?, juzgado?, nurej? } }` -> **201 con el caso**, con la misma forma que `GET /casos/:id` (la misma fila: los documentos, el mapa de seudónimos y las tareas siguen vinculados). Exactamente uno de `id`/`nuevo` (400). Área o tipo de caso inexistentes: 400; tipo de caso inactivo: 400; tipo que no pertenece al área elegida: 400. Un cliente ajeno: 404 (el admin solo puede vincular uno del mismo abogado de la admisión: 400). El caso queda `en_evaluacion`, etapa `inicio`, prioridad `media` por defecto, `fecha_inicio` de hoy en Bolivia. Una segunda confirmación o una admisión ya convertida: 404.
- `DELETE /:id` -> 200 `{ message }`; borra el caso, documentos, mapa, tareas y archivos. Un `DELETE ... WHERE id AND estado = 'admision' [AND abogado_id] RETURNING id` atómico: los archivos solo se borran si se borró la fila; si no (ya confirmada, ajena, inexistente) 404.
- Los 404 cubren lo ajeno y lo que no es una admisión (un caso normal).

### Agente
- `AGENTES.admision` (versión 1, 2048 tokens, `soloEnEstado: 'admision'`); la instrucción del mensaje de usuario es ahora parte de la configuración de cada agente. Lanzar `admision` sobre un caso que no es una admisión: 400; `resumen` sirve en cualquiera. El borrador no tiene cliente: los «nombres conocidos» de la anonimización salen solo del abogado.
- Validador (`validador-esquema.ts`): `type` como unión (`["string","null"]`), `number`, `integer` (solo enteros; `hijos.cantidad` lo usa) (con `minimum`/`maximum`, rechaza NaN e infinito), `null` y `enum`.
- Proveedor falso: `salida-admision-falsa.ts`, determinista (tipo de proceso por palabras clave, partes por orden de aparición, contacto en la ventana hasta la siguiente mención, hijos por `[MENOR_n]`, faltantes calculados). Con `x-ia-escenario: inventa` añade una parte con un seudónimo no enviado.
- Duplicados (`duplicados.ts`): entre los clientes del abogado de la admisión (también para el admin), prefiltrados en SQL por `abogado_id` y por teléfono (últimos 8 dígitos), correo o alguna palabra (3+ letras, sin tildes) del nombre, con tope de 500 candidatos; teléfono = últimos 8 dígitos (mínimo 7), correo en minúsculas, nombre = el más corto (2 palabras o más) incluido palabra por palabra en el otro, sin tildes; máximo 5, ordenados teléfono, correo, nombre.
- Sugerencia de catálogos (`sugerir-catalogos.ts`): un único tipo de caso activo cuyo nombre contenga la palabra del proceso; si no, un único área «familiar» para procesos de familia; si no, vacíos.

### Edades de menores (resuelto)
Una edad de menor («la menor Lucía, de 9 años») recibe un seudónimo `[MENOR_n]` estable entre recálculos (clave reservada `MENOR|edad@<uuid>:<posición>` en el mapa, ligada al documento; ver `FASE4_ANONIMIZACION.md`), así que la guardia no responde `documento_desactualizado` por ellas. Las claves se podan del mapa al borrar el documento. Sigue valiendo que la guardia solo pasa tras una anonimización estable: tras la primera pasada puede hacer falta regenerar una vez antes de revisar (como hace `crud-check-ia.js`).

### La propuesta solo sale por `/propuesta`
Para las tareas del agente `admision`, `GET /casos/:id/ia/tareas` y `/:tareaId` devuelven `resultado: null`; el progreso se sigue con `estado`, `errorCodigo` y `advertencias`. Los datos reales de las partes solo salen por `GET /admisiones/:id/propuesta`.
