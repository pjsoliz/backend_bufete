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

## Decisiones del usuario (2026-12-18)
1. **Cliente**: añadir CI + extensión, dirección, fecha de nacimiento, estado civil, ocupación y notas internas (aprobado el cambio de esquema y API, aditivo). La lista de clientes devuelve también `casosActivos` y `ultimaActividad` para ordenar y filtrar Activos/Inactivos.
2. **Cita**: poder vincularla a un caso al crearla/editarla a mano (`casoId` en el alta y edición; el caso debe ser del mismo cliente y abogado).
3. **Etapas procesales**: usar la lista propuesta, configurable en tabla; un abogado la valida después.
4. **Orden**: 10A → 10B (Agente) → 10C → 10D → 10E.
