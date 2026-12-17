# Fase 4: anonimización con revisión del abogado (plan)

Objetivo: de cada documento con texto extraído se obtiene una versión anonimizada, consistente dentro del caso, que el abogado revisa y corrige. Solo un documento **revisado** podrá usarse con los agentes de IA (Fase 5 en adelante). Decisión del usuario: detección **con reglas dentro del backend** (sin servicio Python).

## Qué se detecta (módulo `src/modules/anonimizacion/`)
| Categoría | Seudónimo | Cómo |
|---|---|---|
| Nombres de personas | `[PERSONA_n]` | 1) Nombres que el sistema ya conoce del caso (cliente y abogados), con sus variantes (solo apellidos, mayúsculas, sin tildes). 2) Disparadores: «señor/a», «Sr./Sra.», «don/doña», «demandante», «demandado/a», «cónyuge», «esposo/a», «padre/madre», «ciudadano/a» + 2-5 palabras con mayúscula inicial. 3) Secuencias de 2-5 palabras en MAYÚSCULAS que no sean términos jurídicos (lista de exclusión: JUZGADO, ESTADO, PLURINACIONAL, LEY, etc.), reforzadas con una lista de nombres y apellidos frecuentes en Bolivia. |
| Datos de menores | `[MENOR_n]` | Nombres tras «el/la menor», «hijo/a», «niño/a», «adolescente», y edades asociadas. |
| CI | `[CI_n]` | 5-9 dígitos con complemento (`-1A`) y extensión (LP, CB, SC, OR, PT, CH, TJ, BE, PD), con o sin «C.I.». |
| NIT | `[NIT_n]` | Número tras «NIT». |
| Teléfonos | `[TELEFONO_n]` | +591 / 591, móviles de 8 dígitos (6 o 7), fijos. |
| Correos | `[CORREO_n]` | Patrón de correo. |
| Direcciones | `[DIRECCION_n]` | «calle, c., av., avenida, zona, barrio, urb., pasaje, nro., N°…» hasta el siguiente signo. |
| Fechas de nacimiento | `[FECHA_NAC_n]` | Fechas junto a «nacido/a», «fecha de nacimiento», «nació». |
| Placas | `[PLACA_n]` | 3-4 dígitos + 3 letras. |
| Causa / NUREJ | `[CAUSA_n]` | «NUREJ», «causa N°», «expediente N°». |
| Matrícula DD.RR. | `[MATRICULA_n]` | «matrícula (computarizada) N°…». |
| Cuentas bancarias | `[CUENTA_n]` | 10-20 dígitos junto a «cuenta». |
| Juzgados y tribunales | `[JUZGADO_n]` | (Fase 5) «Juzgado / Sala / Tribunal / Fiscalía» + descriptores («Público de Familia»), número u ordinal («3°», «Nº 2», «Tercero») y la ciudad que la acompaña («de El Alto», «- La Paz»): la denominación completa es un solo dato. Solo cuenta si trae número o ciudad: «Tribunal Supremo de Justicia» o «Juzgado de Familia» a secas quedan visibles. |
| Lugares | `[LUGAR_n]` | (Fase 5) Lista modesta de municipios, provincias, barrios y zonas de La Paz, El Alto, Cochabamba y Santa Cruz (con inicial mayúscula) y los disparadores «Villa X», «Urbanización X», «comunidad X», «provincia X». Las capitales de departamento, El Alto y «Bolivia» se mantienen visibles. «zona X» lo cubre DIRECCION. |
| Instituciones | `[INSTITUCION_n]` | (Fase 5) «Unidad Educativa / Colegio / Hospital / Clínica / Banco» + nombre propio (hasta 6 palabras), empresas terminadas en S.R.L., S.A., S.A.S. o Ltda., y el empleador tras «trabaja en / para». «Banco Central de Bolivia» queda visible. |
| Fechas | `[FECHA_n (AAAA)]` | (Fase 5) Fecha completa con año de 4 cifras: «12 de marzo de 2021», «12/03/2021», «12-03-2021», «12.03.2021», «2021-03-12» (día 1-31, mes 1-12). FECHA_NAC tiene prioridad sobre FECHA. |
| Montos | `[MONTO_n]` | (Fase 5) «Bs 1.500», «Bs. 1500,50», «1.500 bolivianos», «$us 200», «200 dólares» y la cifra en letras entre paréntesis con «00/100». |

**Forma del seudónimo de FECHA:** `[FECHA_<n> (<año>)]`, por ejemplo `[FECHA_3 (2021)]` (un espacio y el año entre paréntesis, dentro de los corchetes). Se conserva el año para no perder la cronología. Todos los demás seudónimos son `[CATEGORIA_n]`. Expresión que los reconoce todos: `/\[[A-Z_]{1,20}_\d{1,9}(?: \(\d{4}\))?\]/`. El año sale de la fecha original; el mismo texto de fecha reutiliza el mismo seudónimo en todo el caso (dos escrituras distintas de la misma fecha reciben seudónimos distintos).

Consistencia: el mismo dato (normalizado: minúsculas, sin tildes ni espacios dobles) recibe el mismo seudónimo en **todos los documentos del caso**. Las variantes parciales de un nombre ya conocido («Pérez Mamani», «JUAN PEREZ») reciben el mismo seudónimo.

## Datos (migración `004_anonimizacion.sql`)
- `caso_seudonimos`: `caso_id` (PK), `mapa_cifrado`, `version`. El mapa (dato real ↔ seudónimo y contadores) se guarda **cifrado con AES-256-GCM**, clave `ANONIMIZACION_CLAVE` (32 bytes en base64) en `.env`. **Nunca sale del servidor**: ninguna ruta lo devuelve.
- `anonimizaciones`: `documento_id` (único), `texto_anonimo`, `entidades` (posiciones en el texto original, categoría y seudónimo; sin el valor), `ajustes` (añadidos/quitados por el abogado, solo posiciones), `cobertura` (conteo por categoría), `estado` (`borrador | revisado`), `version`, `version_mapa` (versión del mapa del caso con que se generó), `revisado_por_usuario_id`, `revisado_en`, timestamps.
- `auditoria_documentos`: `documento_id`, `caso_id`, `usuario_id`, `accion` (subir, ver_texto, descargar, eliminar, anonimizar, ajustar, revisar, ver_anonimizacion), `version` (solo en `revisar`), `fecha`. Sin contenido ni nombres (hallazgo H6 de la auditoría de la Fase 3).
- `caso_documentos.texto_anonimizado` queda en desuso (se usa `anonimizaciones`).

## API (`/api/casos/:casoId/documentos/:documentoId/anonimizacion`, alcance por abogado)
| Método | Ruta | Qué hace |
|---|---|---|
| POST | `/` | Genera o regenera. 409 si el documento no tiene texto extraído. |
| GET | `/` | `{ estado, version, textoAnonimo, entidades, cobertura, revisadoPor, revisadoEn }` |
| PUT | `/ajustes` | `{ agregar: [{inicio, fin, categoria}], quitar: [{inicio, fin}] }`. Recalcula y vuelve a `borrador`. Lo agregado entra al mapa del caso y se aplica también en los otros documentos al regenerarlos. |
| POST | `/revisar` | Cuerpo opcional `{ version?: number }`. Si viene y no coincide con la versión actual, 409. Marca `revisado` con usuario y fecha. Cualquier cambio posterior lo devuelve a `borrador`. |

`DocumentoResumen` añade `estadoAnonimizacion: 'sin_anonimizar' | 'borrador' | 'revisado'`.

## Pantalla (frontend)
- En la lista de documentos: badge del estado de anonimización y acción «Anonimizar / Revisar».
- Ruta `casos/:id/documentos/:docId/anonimizacion`: original y anonimizado lado a lado, con los datos detectados resaltados por categoría y una leyenda con los conteos.
- Seleccionar texto en el original → «Anonimizar también» con su categoría. Pulsar un resaltado → «No es dato personal».
- Botón **«He revisado este documento»** con confirmación. Aviso permanente: la detección automática no es perfecta; la revisión es obligatoria.

## Verificación
- `scripts/crud-check-anonimizacion.js`: flujo completo, aislamiento entre abogados (404), el mapa nunca aparece en ninguna respuesta, los cambios devuelven a `borrador`, consistencia entre dos documentos del mismo caso y auditoría sin contenido.
- `scripts/eval-anonimizacion.js`: documentos **ficticios** con datos sembrados; mide cobertura por categoría (datos encontrados / sembrados) y falsos positivos. Meta: ≥ 98 % en datos estructurados (CI, teléfonos, correos, NIT, placas); en nombres se informa la cifra real. La revisión humana sigue siendo obligatoria.

## Requisito antes de empezar
`ANONIMIZACION_CLAVE` en `backend_bufete/.env` (Claude no edita `.env`). Si se pierde la clave, los mapas no se pueden descifrar.

## Implementación (precisiones respecto al plan)
Fase 5 (sección 1): se añaden JUZGADO, LUGAR, INSTITUCION, FECHA y MONTO (`motor/detectores-ampliados.ts`) y el escáner de riesgo residual (`motor/escaner.ts`). No hizo falta migración: `categoria` y `cobertura` van en JSONB y no hay un CHECK de categorías; `DTO ajustes` acepta las nuevas porque usa `CATEGORIAS`.

Estado: implementada en `src/modules/anonimizacion/` (motor puro en `motor/`), migración `004_anonimizacion.sql` aplicada y reflejada en `database.sql`.

- **Clave:** `ANONIMIZACION_CLAVE` (base64, 32 bytes) vía `ConfigService`. Obligatoria solo con `NODE_ENV=production` (el arranque falla). En desarrollo, sin clave, las cuatro rutas responden **503** «Falta configurar ANONIMIZACION_CLAVE» (se comprueba antes que el 404) y el resto del backend funciona. El cifrado ata cada mapa al id del caso (AAD).
- **Respuesta (POST, GET, PUT, revisar):** `{ estado, version, textoAnonimo, entidades: [{inicio, fin, categoria, seudonimo}], cobertura: {CATEGORIA: n}, revisadoPor: string|null, revisadoEn: string|null }`. `inicio`/`fin` son índices UTF-16 (`String.slice`, `fin` exclusivo) sobre el texto de `/texto`. `revisadoPor` es el nombre del abogado vinculado o, si no hay, el del usuario/correo. Nunca se devuelve el mapa ni el valor de ningún dato.
- **Códigos:** POST `/` 201 (409 sin texto extraído, 413 si el texto supera 1.000.000 de caracteres, 422 «El documento es demasiado complejo para anonimizarlo automáticamente» si el cálculo agota 20 s o la memoria; en ese caso no se guarda nada); GET 404 si aún no se generó (o documento/caso ajeno o inexistente); PUT `/ajustes` 200 (404 si no se generó, 400 si un rango, categoría o dato agregado no es válido o si `quitar` no coincide exactamente con una entidad o un agregado, 413 y 422 como en POST); POST `/revisar` 200 (404 si no se generó, 409 «El documento cambió desde que lo abriste; revísalo de nuevo» si `version` no coincide, 400 si `version` no es un entero).
- **Ajustes incrementales:** `PUT /ajustes` se suma a los ajustes anteriores del documento (no los reemplaza). Máximo 500 elementos (`agregar` + `quitar`) por petición y 2000 acumulados.
- **Datos agregados (`agregar`):** mínimo 2 caracteres alfanuméricos y máximo 500 caracteres; `PERSONA` y `MENOR` admiten como máximo 6 palabras y 80 caracteres (400 con mensaje si no se cumple). Si el rango solapa parcialmente una entidad detectada (o a otro agregado), la entidad resultante es el **rango unión**: nunca queda expuesto un trozo. La entidad devuelta puede ser, por tanto, más larga que el rango enviado.
- **Quitar (`quitar`):** solo acepta un rango que coincida exactamente con una entidad actual (la de `entidades`) o con un agregado; cualquier otro rango, 400. Quitar una entidad la guarda en `noEsDato` como `CATEGORIA|valor normalizado` (se aplica a todos los documentos del caso) y deshace los agregados que la tocan. Quitar un agregado solo lo deshace (no entra a `noEsDato`); si el mapa del caso o la detección automática vuelven a marcar ese mismo rango, se oculta solo en este documento. `agregar` sobre un rango quitado antes lo restablece y retira únicamente la entrada `CATEGORIA|valor` de `noEsDato` de esa categoría.
- **«No es dato»:** al quitar una entidad, `CATEGORIA|valor normalizado` se guarda en el mapa del caso (`noEsDato`) y deja de anonimizarse en todos los documentos del caso al regenerar (los mapas guardados antes con solo el valor, sin categoría, ya no se aplican). Lo agregado entra al mapa y se aplica también en los demás documentos al regenerarlos.
- **Mapa limpio:** el mapa solo recibe los ganadores finales del motor (sin entradas de candidatos que luego perdieron un solapamiento). Las **edades de menores** («de 9 años») se anonimizan en su documento con un seudónimo `[MENOR_n]` propio, pero no entran a las entradas del mapa: «plazo de 8 años» en otro documento no se reemplaza.
- **Seudónimos literales:** en el texto anónimo, los fragmentos del original con forma de seudónimo (`[PERSONA_1]`, `[CI_9]`, `[FECHA_1 (2021)]`...) se escriben con `⟦ ⟧` (`⟦PERSONA_1⟧`) para no confundirlos con los reales. Las posiciones de `entidades` siguen siendo las del original; quien reconstruya el texto anónimo a partir del original y las entidades debe aplicar la misma sustitución a los tramos que quedan entre entidades.
- **Revisión ligada a la versión:** `POST /revisar` con `{ version }` falla con 409 si el documento cambió. La auditoría de `revisar` guarda esa versión. Si el mapa del caso gana entradas o cambia `noEsDato`, los **otros** documentos del caso en estado `revisado` pasan a `borrador` (y suben su `version`) en la misma transacción; `DocumentoResumen.estadoAnonimizacion` lo refleja. Esos documentos conservan su texto anónimo anterior hasta que se regeneren (`anonimizaciones.version_mapa` guarda la versión del mapa con que se generó cada uno).
- **Regenerar** (`POST /`) conserva los ajustes del abogado y devuelve el documento a `borrador`. Los demás documentos del caso no cambian hasta que se regeneren.
- **Variantes de nombres:** de los nombres conocidos (cliente y abogado del caso) y de toda persona del mapa con 3 o más palabras se derivan variantes (pares de palabras, apellidos sueltos con inicial mayúscula) que reciben el mismo seudónimo; si una variante pertenece a dos personas distintas, no se une. Límites: 20 variantes por nombre (primero las subsecuencias más largas), 8 palabras por nombre y 500 personas del mapa para alias; la búsqueda va por lotes de 150 alternativas. Los nombres de dos palabras detectados no se enlazan con versiones más largas que aparezcan después.
- **Cálculo aislado (ReDoS):** el motor corre en un `worker_threads.Worker` (`motor/ejecutar-aislado.ts`, 2 a la vez, 512 MB, 20 s) y las expresiones regulares usan tramos acotados (`\s{0,5}`, `{0,60}`...), sin cuantificadores ilimitados encadenados. `eval-anonimizacion` comprueba «C.I.», «NIT», «matrícula», «teléfono» y otras palabras clave seguidas de 20 000 espacios: cada una tarda menos de 200 ms.
- **Concurrencia:** el cálculo va **fuera** de la transacción: se lee el mapa y su versión sin bloqueo, se calcula en el worker, se abre la transacción con `SELECT ... FOR UPDATE` y, si `caso_seudonimos.version` o la versión del documento cambiaron, se vuelve a leer y calcular (máximo 3 intentos; el último calcula ya con el bloqueo tomado, así que no falla por competencia). La verificación genera seis documentos a la vez sin repetir seudónimos.
- **Auditoría:** `auditoria_documentos` (ids, acción, fecha; sin claves foráneas a documento ni caso, solo `usuario_id` con `SET NULL`). Acciones: subir, ver_texto, descargar, eliminar (módulo de documentos), anonimizar, ajustar, revisar (dentro de la misma transacción, con la versión revisada) y ver_anonimizacion (`GET`; si no se puede registrar, la petición falla). Subir y eliminar son de mejor esfuerzo (aviso en el log si falla); ver_texto y descargar fallan la petición si no se puede registrar.
- **`DocumentoResumen.estadoAnonimizacion`** (`sin_anonimizar | borrador | revisado`) en la lista de documentos, en la subida y en `documentos` de `GET /casos/:id`.
- **Límites conocidos del motor:** nombres sin disparador («señor», «menor»...), sin lista conocida y sin ser del cliente/abogado (por ejemplo, un familiar mencionado de pasada) no se detectan: el abogado los agrega. Fechas de nacimiento solo junto a «nacido/nació/fecha de nacimiento». Los topónimos (Santa Cruz, La Paz...) no se toman por nombres.

## Escáner de riesgo residual (Fase 5)
`escanearRiesgoResidual(textoAnonimo): { categoria, inicio, fin }[]` (exportada en `motor/motor.ts`; función pura, solo posiciones UTF-16 del texto anónimo, nunca el valor). Categorías: `DIGITOS` (5+ dígitos o grupos de dígitos separados por espacio, «/», «.» o «-»), `CORREO` (`@`), `TELEFONO` (`+591` o 8 dígitos que empiezan por 6 o 7), `NOMBRE_PROBABLE` (2 o más palabras seguidas con inicial mayúscula que no son términos jurídicos) y `NOMBRE_DICCIONARIO` (nombre o apellido de las listas). Ignora los seudónimos, los literales `⟦ ⟧`, los términos jurídicos y las capitales. Expresiones acotadas: 20 000 espacios tardan menos de 200 ms. Es una red de seguridad (alimentará la guardia de envío), no sustituye la revisión: no detecta placas, montos ni fechas escritas con palabras.
