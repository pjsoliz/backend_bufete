# Fase 10: pulido de UX/UI y rediseño del Agente

Origen: guía de pruebas completada por el usuario (2026-12-18) + apuntes del «Curso de IA para Profesionales del Derecho» (clases 1 y 2). Prioridad del usuario: **UX antes que UI**, intuitivo para un abogado, aprovechar el espacio, todo en modales centrados y coherentes.

## Ideas del curso que se incorporan
- **Revisión crítica («abogado del diablo») con tres revisores independientes**: *Catedrático* (fundamentos jurídicos), *Abogado contrario* (rebate nuestra posición), *Juez* (cómo lo interpretaría). Un **coordinador** reúne y clasifica los hallazgos: **rojo** = coinciden los tres (importante), **amarillo** = algunos (comprobar), **verde** = forma/coherencia. El abogado decide qué cambiar y puede pedir otra revisión. La coincidencia no garantiza acierto: verificación humana siempre.
- **Documentos de trabajo**: dictamen jurídico interno, informe de viabilidad para el cliente (lenguaje claro), propuesta de conciliación/negociación previa, **estrategia probatoria** (objeto de prueba, carga de la prueba, medios, riesgos y alternativas, lista de comprobación), guion de interrogatorio (objetivo, respuesta posible, fundamento, repregunta).
- **Auditor de resultados de IA**: revisa un texto (propio o de IA) buscando errores, contradicciones y referencias dudosas.
- **Iterar**: la estrategia se actualiza cuando entran documentos nuevos.
- **Expediente compacto** (más adelante): escrito + anexos en un PDF con portada, índice y numeración.

## 10A. Base de UI (solo frontend, sin cambios de API)
1. **Menú lateral plegable** (botón para comprimir a solo iconos con tooltip; recuerda la preferencia; en móvil, menú deslizante).
2. **Aprovechar el ancho**: contenedores fluidos en Clientes, Casos, Citas, Agente, Dashboard (hoy quedan márgenes vacíos).
3. **Modales estandarizados**: un único patrón para ver/crear/editar/eliminar (cabecera, cuerpo, pie con acciones), tamaños coherentes, sin defectos de borde/espaciado.
4. **Iconos alineados con su texto** en todo el sistema (labels de formularios, botones, tarjetas, tablas): una sola clase/componente de campo.
5. **Configuración en una sola pantalla con pestañas**: Perfil · Seguridad (contraseña) · Preferencias (tema claro/oscuro).
6. **Pantalla de anonimización más amplia** (modal `xl`, columnas Original/Anonimizado con más aire) y acciones más claras: seleccionar texto → «Ocultar como…» (tipo); en un resaltado → «Mostrar (no es dato)» / «Cambiar tipo».
7. **Clientes**: orden por actividad (con casos activos y movimiento reciente arriba; inactivos/cerrados abajo) y filtro «Activos / Inactivos / Todos».

## 10B. Agente «chat primero» (backend + frontend)
Un solo espacio tipo ChatGPT/Gemini, a ancho completo:
- **Lista de conversaciones plegable** a la izquierda; chat al centro.
- **Una caja de mensaje** con 📎 adjuntar documentos (sube y anonimiza ahí mismo), selector de **caso** como chip, y **acciones rápidas** como chips: *Analizar documento*, *Redactar escrito*, *Revisión crítica*, *Dictamen*, *Informe para el cliente*, *Estrategia probatoria*, *Nuevo asunto*.
- **Los resultados aparecen como tarjetas dentro del chat** (análisis, borrador, revisión crítica, propuesta de asunto), con botón «Abrir» (modal) y «Descargar Word».
- **Nuevo asunto desde el chat**: adjuntas la demanda → tarjeta compacta «Crear asunto» con cliente(s), caso y cita en un solo resumen editable en línea → «Crear todo». Sin asistentes de varios pasos.
- **Borrador** con pestañas claras: *Texto* · *Revisión crítica* (rojo/amarillo/verde por revisor) · *Versiones*. Se sustituye «Contraparte/Juez/Historial» por esta vista.
- **Citas**: el texto solo se fundamenta en normas verificadas; las no verificadas se listan aparte como «A comprobar», nunca como fundamento.
- Backend: agente `revisor_critico` (tres perspectivas + coordinador, salida con severidad por hallazgo) aplicable a borradores y a documentos subidos; nuevos tipos de escrito (`dictamen`, `informe_cliente`, `conciliacion`, `estrategia_probatoria`); el chat acepta adjuntos en el mismo envío.

## 10C. Casos: control procesal guiado
- **Etapas del proceso familiar** como línea visual (stepper): solo se puede **confirmar la siguiente etapa** (con fecha y nota); no se retrocede. El admin puede corregir con motivo (auditado).
- **Dos líneas de tiempo**: *Juzgado* (decretos, citaciones, audiencias, resoluciones, con fecha y documento) y *Despacho* (notas internas, tareas, llamadas). Las etapas confirmadas aparecen en la del juzgado.
- Propuesta de etapas (a validar por un abogado): Demanda presentada → Admisión → Citación → Contestación → Audiencia preliminar → Audiencia complementaria → Sentencia → Apelación → Ejecución/cumplimiento → Archivo.
- Requiere migración (tabla de etapas por tipo de proceso y eventos con origen juzgado/despacho).

## 10D. Dashboard y analíticas por rol
- **Abogado**: su panel es **«Mi desempeño»** con sus datos reales: casos nuevos/cerrados por mes, casos por estado y etapa, clientes atendidos, citas cumplidas/canceladas/no asistidas, tiempo promedio por etapa, uso del Agente, y **recomendaciones** por reglas (plazos próximos, casos sin movimiento en X días, citas sin confirmar, documentos sin revisar). Filtro por meses.
- **Admin**: dashboard general + Analíticas comparativas (ranking, carga por abogado). Corregir los botones del dashboard que no llevan a ningún sitio.
- **Formularios**: ampliar campos de cliente y cita (ver decisiones pendientes).

## 10E. Centro de ayuda
Reescribirlo como guía de uso de las funciones actuales (basada en `GUIA_DE_PRUEBAS.md`), con buscador y secciones por módulo; ayudas contextuales «?» en pantallas complejas (Agente, anonimización, control procesal).

## 10F. Proveedor real (Gemini Flash)
Conector del proveedor; el usuario crea la clave. Plan gratuito: Google puede usar los datos para entrenar → solo con documentos ficticios; para clientes reales, plan de pago.

## 10F Gemini (implementado)
Proveedor `gemini` junto al falso (`src/modules/ia/proveedores/proveedor-gemini.ts`). REST `generateContent` con `fetch` nativo, clave en la cabecera `x-goog-api-key`, salida JSON estructurada (`responseJsonSchema` a partir de `prompts/*.schema.json`), temperatura la del agente con tope 0.3, tokens leídos de `usageMetadata` (alimentan los topes diarios).

**Activarlo** (en `.env`, nunca en Git): `IA_PROVEEDOR=gemini`, `GEMINI_API_KEY=<tu clave>`, `GEMINI_SOLO_DATOS_FICTICIOS=true` y reiniciar la API. Sin clave o sin esa confirmación, el arranque falla con un mensaje claro. Con clave de pago: `GEMINI_SOLO_DATOS_FICTICIOS=false` y `GEMINI_PLAN_PAGO=true`. Con Gemini, `IA_REVISION_AUTOMATICA=true` impide arrancar (la revisión debe ser humana).

| Variable | Defecto | Uso |
|---|---|---|
| `GEMINI_API_KEY` | (obligatoria) | Clave de Google AI Studio |
| `GEMINI_MODELO` | `gemini-2.5-flash` | Modelo configurable. `gemini-flash-latest` daba 503 (alta demanda) de forma persistente en el nivel gratuito; alternativa: `gemini-flash-lite-latest` |
| `GEMINI_PRESUPUESTO_RAZONAMIENTO` | 0 | Tokens de razonamiento (`thinkingConfig.thinkingBudget`). `maxOutputTokens` = `maxTokens` del agente + este presupuesto. Si el modelo rechaza 0 (400), el proveedor repite con 128 y lo recuerda |
| `GEMINI_SOLO_DATOS_FICTICIOS` / `GEMINI_PLAN_PAGO` | (obligatorio) | `true` / vacío con clave gratuita; `false` / `true` con clave de pago |
| `GEMINI_TIMEOUT_MS` | 60000 | Tiempo máximo de una llamada (si no se define `IA_TIEMPO_MAX_MS`, este también rige la espera de la tarea) |

**Errores** (código de la tarea): 429 `limite_proveedor` (se reintenta respetando `Retry-After`; si indica cuota diaria agotada, no); 401/403 `clave_invalida`; 400 `salida_invalida`; 5xx `error_proveedor` (se reintenta); tiempo agotado `tiempo_agotado` (con Gemini, un solo reintento); `finishReason` SAFETY/RECITATION/PROHIBITED_CONTENT/BLOCKLIST/SPII/IMAGE_SAFETY `bloqueo_seguridad`; MAX_TOKENS `salida_truncada` (no se reintenta); respuesta vacía `respuesta_vacia`; OTHER/LANGUAGE con texto `salida_invalida`. Los tokens del tope diario son los reales de `usageMetadata` (también en intentos fallidos); sin ellos, la entrada estimada. `IA_TIEMPO_MAX_MS` queda sin definir (30 s falso, 60 s Gemini). Los códigos nuevos son aditivos: el frontend (`ia-errores.ts`) debe mostrarles un texto (falta `salida_truncada`). No se registra texto enviado ni recibido.

**Advertencia:** en el nivel gratuito Google puede usar los datos para mejorar sus productos. Usar solo documentos ficticios; para clientes reales, plan de pago. El proveedor solo recibe lo que pasó por la guardia de anonimización. La cabecera `x-ia-escenario` se ignora con Gemini.

**Probar la conexión:** `node scripts/probar-gemini.js` (llamada mínima con texto ficticio; solo corre con `IA_PROVEEDOR=gemini`).

**Volver al falso:** `IA_PROVEEDOR=falso` (o quitar la línea) y reiniciar.

## Decisiones del usuario (2026-12-18)
1. **Cliente**: añadir CI + extensión, dirección, fecha de nacimiento, estado civil, ocupación y notas internas (aprobado el cambio de esquema y API, aditivo). La lista de clientes devuelve también `casosActivos` y `ultimaActividad` para ordenar y filtrar Activos/Inactivos.
2. **Cita**: poder vincularla a un caso al crearla/editarla a mano (`casoId` en el alta y edición; el caso debe ser del mismo cliente y abogado).
3. **Etapas procesales**: usar la lista propuesta, configurable en tabla; un abogado la valida después.
4. **Orden**: 10A → 10B (Agente) → 10C → 10D → 10E.
