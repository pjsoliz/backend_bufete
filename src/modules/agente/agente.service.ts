import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { timingSafeEqual } from "node:crypto";
import { DataSource, Repository } from "typeorm";
import { esViolacionUnica } from "../../common/utils/violacion-unica";
import { Alcance } from "../../common/utils/alcance";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import { Abogado } from "../../entities/abogado.entity";
import { Caso } from "../../entities/caso.entity";
import { CitaVerificada } from "../../entities/ia-borrador.entity";
import { IaConversacion } from "../../entities/ia-conversacion.entity";
import { IaMensaje, TipoReferencia } from "../../entities/ia-mensaje.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { PATRON_SEUDONIMO } from "../anonimizacion/motor/tipos";
import { DocumentosService } from "../documentos/documentos.service";
import { NombreAgente, etiquetaVersion } from "../ia/agentes";
import {
  ContextoChat,
  esContextoChat,
  esSalidaEspecialista,
  esSalidaRecepcionista,
  MensajeContexto,
  SalidaEspecialista,
  textoDeEspecialista,
  unirApartados,
} from "../ia/chat-tipos";
import { escenarioDeCabecera } from "../ia/escenario";
import { GuardiaBloqueoError, GuardiaEnvioService } from "../ia/guardia-envio.service";
import { IaAuditoriaService } from "../ia/ia-auditoria.service";
import { IaColaService } from "../ia/ia-cola.service";
import { leerConfigIa, MAX_CARACTERES_TAREA, MARGEN_BARRIDO_MS, TOPE_TOTAL_TAREA_MS } from "../ia/ia-config";
import { ADVERTENCIA_DATOS_AJENOS, excepcionDeGuardia } from "../ia/ia.service";
import { rehidratar, seudonimosEn } from "../ia/rehidratar";
import { NormasService } from "../normas/normas.service";
import { asegurarCasoDeRedaccion } from "../redaccion/acceso";
import { verificarCitas } from "../redaccion/verificador-citas";
import { articulosDeEspecialidad } from "./articulos-chat";
import {
  ActualizarConversacionDto,
  ConversacionResumen,
  ConversacionVista,
  CrearConversacionDto,
  EnviarMensajeDto,
  EnvioMensajeVista,
  EspecialidadVista,
  MAX_TEXTO_MENSAJE,
  MensajeVista,
  RespuestaVista,
  TITULO_POR_DEFECTO,
  VincularDto,
} from "./dto/agente.dto";
import { ESPECIALIDADES, Especialidad, especialidadDisponible, RESPUESTA_FUERA_DE_ALCANCE } from "./especialidades";
import { DatosRequisitos, evaluarRequisitos, ResultadoRequisitos, TipoEscritoRequisitos } from "./requisitos-escrito";

const INTERVALO_REVISION_MS = 30_000;
/** Un mensaje `procesando` sin terminar tras tanto tiempo (dos tareas seguidas más el margen del barrido) pasa a `fallido`. */
const TOPE_MENSAJE_PROCESANDO_MS = 2 * TOPE_TOTAL_TAREA_MS + MARGEN_BARRIDO_MS;
/** Mensajes del abogado por usuario y hora. */
export const MAX_MENSAJES_POR_HORA = 60;
/** Mensajes que entran al contexto del agente y su tope de caracteres. */
const MAX_MENSAJES_CONTEXTO = 10;
const MAX_CARACTERES_CONTEXTO = 12_000;
/** Mensajes que devuelve `GET /conversaciones/:id` y conversaciones que lista `GET /conversaciones`. */
const MAX_MENSAJES_VISTA = 100;
const MAX_LISTADO = 50;
const MAX_TITULO_AUTOMATICO = 60;
/** Título de una conversación que empieza con una acción en vez de con una pregunta. */
const TITULO_DE_ACCION: Record<VincularDto["tipo"], string> = {
  admision: "Documento sin caso",
  analisis: "Análisis de documento",
  flujo: "Redacción de escrito",
  borrador: "Redacción de escrito",
  revision: "Revisión como juez",
};

export const ADVERTENCIA_CITAS_CHAT =
  "Hay normas citadas sin verificar o derogadas: confírmalas contra la norma oficial antes de usarlas";
const SEUDONIMO_DESCONOCIDO = "[dato]";
/** Intentos rechazados (409/422) por usuario y hora antes de responder 429 `demasiados_intentos`. */
export const MAX_INTENTOS_RECHAZADOS_POR_HORA = 120;
const HORA_MS = 3_600_000;
/** Una auditoría `ver_conversacion` como máximo cada 10 minutos por usuario y conversación. */
const VENTANA_AUDITORIA_VER_MS = 600_000;

function demasiados(codigo: string, message: string): HttpException {
  return new HttpException(
    { statusCode: 429, error: "Too Many Requests", message, codigo },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

function conflicto(codigo: string, message: string, extra: Record<string, unknown> = {}): ConflictException {
  return new ConflictException({ statusCode: 409, error: "Conflict", message, codigo, ...extra });
}

/** Comparación de huellas en tiempo constante (ambas son hexadecimales de 64 caracteres). */
function mismaHuella(esperada: string, recibida: string): boolean {
  const a = Buffer.from(esperada, "hex");
  const b = Buffer.from(recibida, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Seudónimos que no se enviaron a la IA se reemplazan por «[dato]» antes de volver a usar un texto como contexto. */
function sinSeudonimosAjenos(texto: string, permitidos: ReadonlySet<string>): string {
  return texto.replace(new RegExp(PATRON_SEUDONIMO.source, "g"), (s) => (permitidos.has(s) ? s : SEUDONIMO_DESCONOCIDO));
}

/** Contenido fijo cuando la consulta no es de ninguna especialidad disponible. */
const CONTENIDO_FUERA_DE_ALCANCE: SalidaEspecialista = {
  respuesta: RESPUESTA_FUERA_DE_ALCANCE,
  citas: [],
  fuentesNoVerificables: [],
  faltantes: [],
  accionSugerida: { tipo: "ninguna", puntosClave: [] },
  confianza: "alta",
};

const RANGO_ROL: Record<string, number> = { abogado: 0, asistente: 1, accion: 2 };

/** Cronológico; la pregunta y su respuesta se crean en la misma transacción (misma marca de tiempo): primero la pregunta. */
function ordenarMensajes(filas: IaMensaje[]): IaMensaje[] {
  return [...filas].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (RANGO_ROL[a.rol] ?? 3) - (RANGO_ROL[b.rol] ?? 3),
  );
}

interface ContextoVista {
  inverso: Map<string, string>;
  enviados: Set<string>;
}

/**
 * Módulo Agente: conversaciones del abogado con un agente. Todo lo que se guarda es texto ANÓNIMO; se rehidrata aquí,
 * solo al responder al dueño (o al admin) y solo con los seudónimos que salieron hacia la IA. El chat no ejecuta nada:
 * la salida del especialista sugiere una acción y el abogado la lanza por las rutas existentes (admisión, análisis,
 * redacción); después se registra el vínculo.
 */
@Injectable()
export class AgenteService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AgenteService.name);
  private temporizador: NodeJS.Timeout | null = null;
  private revisando = false;
  private readonly intentosRechazados = new Map<string, number[]>();
  private readonly vistasAuditadas = new Map<string, number>();

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly anonimizacion: AnonimizacionService,
    private readonly guardia: GuardiaEnvioService,
    private readonly auditoria: IaAuditoriaService,
    private readonly cola: IaColaService,
    private readonly normas: NormasService,
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(Abogado) private readonly abogados: Repository<Abogado>,
    @InjectRepository(IaConversacion) private readonly conversaciones: Repository<IaConversacion>,
    @InjectRepository(IaMensaje) private readonly mensajes: Repository<IaMensaje>,
    @InjectRepository(IaTarea) private readonly tareas: Repository<IaTarea>,
  ) {}

  onModuleInit(): void {
    this.cola.registrarAlTerminarChat((tarea) => this.avanzar(tarea.id));
    void this.retomar();
    this.temporizador = setInterval(() => void this.retomar(), INTERVALO_REVISION_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }

  /* ------------------------------------------------------------------ */
  /* Catálogo                                                           */
  /* ------------------------------------------------------------------ */

  async especialidades(): Promise<EspecialidadVista[]> {
    const filas: { nombre: string; articulos: string }[] = await this.dataSource.query(
      `SELECT n.nombre, count(a.id)::text AS articulos FROM normas n
         LEFT JOIN norma_articulos a ON a.norma_id = n.id GROUP BY n.nombre`,
    );
    const conteo = new Map(filas.map((f) => [f.nombre, Number(f.articulos)]));
    return ESPECIALIDADES.map((e) => ({
      clave: e.clave,
      nombre: e.nombre,
      disponible: e.agente !== null,
      normas: e.normas.map((nombre) => ({ nombre, articulos: conteo.get(nombre) ?? 0 })),
    }));
  }

  /* ------------------------------------------------------------------ */
  /* Conversaciones                                                     */
  /* ------------------------------------------------------------------ */

  async crear(dto: CrearConversacionDto, alcance: Alcance, usuarioId: string): Promise<ConversacionVista> {
    let abogadoId: string;
    let casoId: string | null = null;
    if (dto.casoId) {
      // 404 si el caso es de otro abogado o es una admisión en curso.
      await asegurarCasoDeRedaccion(this.casos, dto.casoId, alcance);
      const caso = await this.casos.findOneOrFail({ where: { id: dto.casoId }, select: { id: true, abogadoId: true } });
      abogadoId = caso.abogadoId;
      casoId = caso.id;
    } else {
      const elegido = alcance ?? dto.abogadoId;
      if (!elegido) throw new BadRequestException("El abogado es requerido");
      await asegurarAbogadoActivo(this.abogados, elegido);
      abogadoId = elegido;
    }
    const conversacion = await this.conversaciones.save(
      this.conversaciones.create({
        abogadoId,
        casoId,
        titulo: dto.titulo?.trim() || TITULO_POR_DEFECTO,
        especialidad: null,
        seudonimosEnviados: [],
        creadoPorUsuarioId: usuarioId,
      }),
    );
    await this.auditar(usuarioId, casoId, "crear_conversacion", conversacion.id);
    return { id: conversacion.id, titulo: conversacion.titulo, casoId, especialidad: null, mensajes: [] };
  }

  async listar(casoId: string | undefined, alcance: Alcance): Promise<ConversacionResumen[]> {
    const parametros: unknown[] = [];
    const condiciones: string[] = [];
    if (alcance) {
      parametros.push(alcance);
      condiciones.push(`(CASE WHEN c.caso_id IS NULL THEN c.abogado_id ELSE ca.abogado_id END) = $${parametros.length}`);
    }
    if (casoId) {
      parametros.push(casoId);
      condiciones.push(`c.caso_id = $${parametros.length}`);
    }
    const filas: {
      id: string;
      titulo: string;
      casoId: string | null;
      casoCodigo: string | null;
      especialidad: string | null;
      ultimoMensajeEn: Date;
      procesando: boolean;
      seudonimos: string[];
    }[] = await this.dataSource.query(
      `SELECT c.id, c.titulo, c.caso_id AS "casoId", ca.codigo_caso AS "casoCodigo", c.especialidad,
              COALESCE((SELECT max(m.created_at) FROM ia_mensajes m WHERE m.conversacion_id = c.id), c.created_at) AS "ultimoMensajeEn",
              EXISTS (SELECT 1 FROM ia_mensajes m WHERE m.conversacion_id = c.id AND m.estado = 'procesando') AS procesando,
              c.seudonimos_enviados AS seudonimos
         FROM ia_conversaciones c LEFT JOIN casos ca ON ca.id = c.caso_id
        ${condiciones.length > 0 ? `WHERE ${condiciones.join(" AND ")}` : ""}
        ORDER BY "ultimoMensajeEn" DESC LIMIT ${MAX_LISTADO}`,
      parametros,
    );
    const inversos = new Map<string, Map<string, string>>();
    const resumenes: ConversacionResumen[] = [];
    for (const f of filas) {
      let titulo = f.titulo;
      // El título automático sale del texto anónimo: se rehidrata para su dueño igual que los mensajes.
      if (f.casoId && seudonimosEn(titulo).length > 0) {
        let inverso = inversos.get(f.casoId);
        if (!inverso) {
          inverso = await this.anonimizacion.mapaInverso(f.casoId);
          inversos.set(f.casoId, inverso);
        }
        titulo = String(rehidratar(titulo, inverso, new Set(f.seudonimos ?? [])).valor);
      }
      resumenes.push({
        id: f.id,
        titulo,
        casoId: f.casoId,
        casoCodigo: f.casoCodigo,
        especialidad: f.especialidad,
        ultimoMensajeEn: f.ultimoMensajeEn,
        procesando: f.procesando,
      });
    }
    return resumenes;
  }

  async obtener(id: string, alcance: Alcance, usuarioId: string): Promise<ConversacionVista> {
    const conversacion = await this.cargar(id, alcance);
    const vista = await this.aVistaConversacion(conversacion);
    // Si el frontend sondea esta ruta, la auditoría no se llena: una entrada cada 10 minutos por usuario y conversación.
    const clave = `${usuarioId}:${conversacion.id}`;
    const ahora = Date.now();
    if (ahora - (this.vistasAuditadas.get(clave) ?? 0) >= VENTANA_AUDITORIA_VER_MS) {
      this.vistasAuditadas.set(clave, ahora);
      if (this.vistasAuditadas.size > 5000) {
        for (const [k, t] of this.vistasAuditadas) if (ahora - t >= VENTANA_AUDITORIA_VER_MS) this.vistasAuditadas.delete(k);
      }
      await this.auditar(usuarioId, conversacion.casoId, "ver_conversacion", conversacion.id);
    }
    return vista;
  }

  async actualizar(id: string, dto: ActualizarConversacionDto, alcance: Alcance): Promise<ConversacionVista> {
    const conversacion = await this.cargar(id, alcance);
    const cambios: Partial<IaConversacion> = {};
    if (dto.titulo !== undefined) cambios.titulo = dto.titulo.trim();
    if (dto.especialidad !== undefined) {
      if (dto.especialidad !== null && !especialidadDisponible(dto.especialidad)) {
        throw new BadRequestException("La especialidad no existe o aún no está disponible");
      }
      cambios.especialidad = dto.especialidad;
    }
    if (Object.keys(cambios).length === 0) throw new BadRequestException("No hay cambios que aplicar");
    await this.conversaciones.update({ id: conversacion.id }, cambios);
    return this.aVistaConversacion(await this.conversaciones.findOneOrFail({ where: { id } }));
  }

  async eliminar(id: string, alcance: Alcance, usuarioId: string): Promise<{ message: string }> {
    const conversacion = await this.cargar(id, alcance);
    // Con el mismo candado que el envío: no se borra mientras otro envío está creando su mensaje.
    await this.dataSource.transaction(async (em) => {
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_conversacion:${id}`]);
      if (await em.exists(IaMensaje, { where: { conversacionId: id, estado: "procesando" } })) {
        throw conflicto("mensaje_en_curso", "La conversación tiene un mensaje en proceso: espera a que termine");
      }
      // Borra los mensajes y las tareas (cascada); la auditoría no tiene claves foráneas y sobrevive.
      await em.getRepository(IaConversacion).delete({ id });
    });
    await this.auditar(usuarioId, conversacion.casoId, "borrar_conversacion", id);
    return { message: "Conversación eliminada exitosamente" };
  }

  /* ------------------------------------------------------------------ */
  /* Mensajes                                                           */
  /* ------------------------------------------------------------------ */

  /**
   * Envía un mensaje del abogado. El texto se anonimiza ANTES de guardarse o enviarse (el original no se guarda):
   * con caso, con el mapa del caso (409 `confirmar_anonimizacion` si cambió y no hay huella válida, 422 si queda un
   * riesgo); sin caso no se admite ningún dato personal (422). Responde 202 con el mensaje del abogado y la respuesta en
   * `procesando`.
   */
  async enviarMensaje(
    conversacionId: string,
    dto: EnviarMensajeDto,
    alcance: Alcance,
    usuarioId: string,
    cabeceraEscenario?: string | string[],
  ): Promise<EnvioMensajeVista> {
    const escenario = escenarioDeCabecera(this.config, cabeceraEscenario);
    const conversacion = await this.cargar(conversacionId, alcance);
    const texto = dto.texto.trim();
    if (texto.length === 0) throw new BadRequestException("El mensaje no puede estar vacío");
    if (texto.length > MAX_TEXTO_MENSAJE) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El mensaje supera el máximo de ${MAX_TEXTO_MENSAJE.toLocaleString("es-BO")} caracteres`,
        codigo: "texto_demasiado_largo",
      });
    }
    const documentoIds = dto.documentoIds ?? [];
    const casoId = conversacion.casoId;
    if (documentoIds.length > 0 && !casoId) {
      throw new BadRequestException("Una conversación sin caso no admite documentos: vincúlala a un caso");
    }
    const proveedor = leerConfigIa(this.config).proveedor;
    this.comprobarIntentos(usuarioId);

    // Límites (429) antes de gastar nada.
    if (await this.mensajes.exists({ where: { conversacionId, estado: "procesando" } })) {
      throw demasiados("mensaje_en_curso", "Espera la respuesta anterior antes de enviar otro mensaje");
    }

    // Documentos: del caso del abogado, revisados y sin riesgo (guardia completa). 404 / 422.
    const textosDocumentos: string[] = [];
    for (const documentoId of documentoIds) {
      await this.documentos.asegurarDocumento(casoId as string, documentoId, alcance);
      try {
        textosDocumentos.push(await this.guardia.verificar(casoId as string, documentoId));
      } catch (error) {
        if (error instanceof GuardiaBloqueoError) {
          await this.auditar(usuarioId, casoId, error.codigo, conversacionId);
          throw excepcionDeGuardia(error);
        }
        throw error;
      }
    }

    const anonimo = await this.anonimizarTexto(conversacion, texto, dto.huella, usuarioId);

    // Contexto del primer paso: la recepcionista (sin especialidad) o el especialista.
    const permitidos = new Set([...conversacion.seudonimosEnviados, ...seudonimosEn(anonimo)]);
    const especialidad = especialidadDisponible(conversacion.especialidad);
    const agente: NombreAgente = especialidad?.agente ?? "recepcionista";
    const historial = await this.construirHistorial(conversacionId, permitidos, anonimo);
    const caracteres =
      historial.reduce((s, m) => s + m.texto.length, 0) + textosDocumentos.reduce((s, t) => s + t.length, 0);
    if (caracteres > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }
    const contexto: ContextoChat = especialidad
      ? await this.contextoEspecialista(conversacion, especialidad, historial, documentoIds, textosDocumentos)
      : {
          tipo: "chat",
          especialidad: null,
          historial: [historial[historial.length - 1]],
          articulos: [],
          tipoProceso: null,
          documentoIds,
        };

    let abogadoMsg: IaMensaje;
    let respuestaMsg: IaMensaje;
    try {
      ({ abogadoMsg, respuestaMsg } = await this.dataSource.transaction(async (em) => {
        await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_conversacion:${conversacionId}`]);
        if (await em.exists(IaMensaje, { where: { conversacionId, estado: "procesando" } })) {
          throw demasiados("mensaje_en_curso", "Espera la respuesta anterior antes de enviar otro mensaje");
        }
        // El límite por hora se comprueba con el candado tomado: dos envíos a la vez no lo saltan.
        const recientes: { n: string }[] = await em.query(
          `SELECT count(*)::text AS n FROM ia_mensajes
            WHERE rol = 'abogado' AND creado_por_usuario_id = $1 AND created_at > LOCALTIMESTAMP - interval '1 hour'`,
          [usuarioId],
        );
        if (Number(recientes[0]?.n ?? 0) >= MAX_MENSAJES_POR_HORA) {
          throw demasiados("demasiados_mensajes", `Máximo ${MAX_MENSAJES_POR_HORA} mensajes por hora: espera un momento`);
        }
        const primero = !(await em.exists(IaMensaje, { where: { conversacionId } }));
        const abogado = await em.save(
          em.create(IaMensaje, {
            conversacionId,
            rol: "abogado",
            textoAnonimo: anonimo,
            contenido: null,
            citas: null,
            especialidad: null,
            estado: "listo",
            errorCodigo: null,
            tareaId: null,
            referenciaTipo: null,
            referenciaId: null,
            creadoPorUsuarioId: usuarioId,
          }),
        );
        const tarea = await em.save(
          em.create(IaTarea, {
            casoId,
            conversacionId,
            agente,
            documentoIds: especialidad ? documentoIds : [],
            estado: "en_cola",
            promptVersion: etiquetaVersion(agente),
            resultado: null,
            errorCodigo: null,
            intentos: 0,
            escenario,
            seudonimosEnviados: [],
            creadoPorUsuarioId: usuarioId,
            contexto,
          }),
        );
        const respuesta = await em.save(
          em.create(IaMensaje, {
            conversacionId,
            rol: "asistente",
            textoAnonimo: null,
            contenido: null,
            citas: null,
            especialidad: especialidad?.clave ?? null,
            estado: "procesando",
            errorCodigo: null,
            tareaId: tarea.id,
            referenciaTipo: null,
            referenciaId: null,
            creadoPorUsuarioId: usuarioId,
          }),
        );
        await em.query(
          `UPDATE ia_conversaciones
              SET seudonimos_enviados = (SELECT COALESCE(array_agg(DISTINCT x), '{}') FROM unnest(seudonimos_enviados || $2::text[]) AS x),
                  titulo = CASE WHEN $3::boolean THEN $4 ELSE titulo END,
                  updated_at = CURRENT_TIMESTAMP
            WHERE id = $1`,
          [
            conversacionId,
            seudonimosEn(anonimo),
            primero && conversacion.titulo === TITULO_POR_DEFECTO,
            anonimo.replace(/\s+/g, " ").trim().slice(0, MAX_TITULO_AUTOMATICO),
          ],
        );
        return { abogadoMsg: abogado, respuestaMsg: respuesta };
      }));
    } catch (error) {
      if (esViolacionUnica(error)) {
        throw demasiados("mensaje_en_curso", "Espera la respuesta anterior antes de enviar otro mensaje");
      }
      throw error;
    }
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId,
      agente: "agente",
      proveedor,
      promptVersion: etiquetaVersion(agente),
      referenciaId: abogadoMsg.id,
      resultado: "enviar_mensaje",
    });
    this.logger.log(`Mensaje ${abogadoMsg.id} en la conversación ${conversacionId} (${agente})`);
    const ctx = await this.contextoDeVista(await this.conversaciones.findOneOrFail({ where: { id: conversacionId } }));
    return {
      mensajeAbogado: await this.aVistaMensaje(abogadoMsg, ctx),
      respuesta: await this.aVistaMensaje(respuestaMsg, ctx),
    };
  }

  async obtenerMensaje(conversacionId: string, mensajeId: string, alcance: Alcance): Promise<MensajeVista> {
    const conversacion = await this.cargar(conversacionId, alcance);
    const mensaje = await this.mensajes.findOne({ where: { id: mensajeId, conversacionId } });
    if (!mensaje) throw new NotFoundException("Mensaje no encontrado");
    return this.aVistaMensaje(mensaje, await this.contextoDeVista(conversacion));
  }

  /**
   * Anonimiza el texto del abogado. Devuelve el texto ANÓNIMO que se guarda y se envía.
   * - Con caso: motor y mapa del caso; un riesgo residual es 422; si el texto anónimo difiere del original hace falta la
   *   huella del texto que el abogado vio (409 `confirmar_anonimizacion` / `texto_cambio`).
   * - Sin caso: no se admite ningún dato personal (422).
   */
  private async anonimizarTexto(
    conversacion: IaConversacion,
    texto: string,
    huella: string | undefined,
    usuarioId: string,
  ): Promise<string> {
    const casoId = conversacion.casoId;
    if (!casoId) {
      const riesgos = await this.anonimizacion.riesgosSinCaso(texto, conversacion.abogadoId);
      if (riesgos.length > 0) {
        await this.auditar(usuarioId, null, "bloqueo_anonimizacion", conversacion.id);
        this.registrarRechazo(usuarioId);
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: "Unprocessable Entity",
          message: "Quita los datos personales o vincula la conversación a un caso",
          codigo: "riesgo_residual",
          campo: "texto",
          riesgos,
        });
      }
      return texto;
    }
    const anonimo = await this.anonimizacion.anonimizarTextoLibre(casoId, texto);
    const riesgos = await this.anonimizacion.riesgosDelTexto(casoId, anonimo);
    if (riesgos.length > 0) {
      await this.auditar(usuarioId, casoId, "bloqueo_anonimizacion", conversacion.id);
      this.registrarRechazo(usuarioId);
      throw new UnprocessableEntityException({
        statusCode: 422,
        error: "Unprocessable Entity",
        message:
          "El mensaje aún parece contener datos personales o nombres que no están en los documentos del caso: descríbelos sin nombres propios",
        codigo: "riesgo_residual",
        campo: "texto",
        riesgos,
      });
    }
    if (anonimo !== texto) {
      const esperada = this.anonimizacion.huellaDeTextoAnonimo(casoId, anonimo);
      if (!huella) {
        this.registrarRechazo(usuarioId);
        throw conflicto("confirmar_anonimizacion", "Revisa el texto anonimizado antes de enviarlo a la IA", {
          textoAnonimo: anonimo,
          riesgos: [],
          huella: esperada,
        });
      }
      if (!mismaHuella(esperada, huella)) {
        this.registrarRechazo(usuarioId);
        throw conflicto("texto_cambio", "El texto anonimizado cambió desde que lo revisaste: revísalo de nuevo");
      }
    }
    return anonimo;
  }

  /**
   * Últimos mensajes anónimos de la conversación (hasta 10 y 12 000 caracteres). Con `actual` (el mensaje que se está
   * enviando, aún no guardado) va al final. Las respuestas de la IA pierden los seudónimos que no se enviaron.
   */
  private async construirHistorial(
    conversacionId: string,
    permitidos: ReadonlySet<string>,
    actual: string | null,
  ): Promise<MensajeContexto[]> {
    const cuantos = actual === null ? MAX_MENSAJES_CONTEXTO : MAX_MENSAJES_CONTEXTO - 1;
    const filas = await this.mensajes.find({
      where: [
        { conversacionId, rol: "abogado", estado: "listo" },
        { conversacionId, rol: "asistente", estado: "listo" },
      ],
      order: { createdAt: "DESC" },
      take: cuantos,
    });
    const previos: MensajeContexto[] = [];
    for (const m of ordenarMensajes(filas)) {
      if (m.rol === "abogado" && m.textoAnonimo) previos.push({ rol: "abogado", texto: m.textoAnonimo });
      else if (m.rol === "asistente" && esSalidaEspecialista(m.contenido)) {
        previos.push({ rol: "asistente", texto: sinSeudonimosAjenos(m.contenido.respuesta, permitidos) });
      }
    }
    const lista: MensajeContexto[] = actual === null ? previos : [...previos, { rol: "abogado", texto: actual }];
    // Si pasa del tope se descartan los más antiguos (la consulta actual siempre queda).
    let total = lista.reduce((s, m) => s + m.texto.length, 0);
    while (lista.length > 1 && total > MAX_CARACTERES_CONTEXTO) {
      total -= (lista.shift() as MensajeContexto).texto.length;
    }
    return lista;
  }

  /** Contexto del especialista: historial, artículos del corpus de sus normas y, con caso, el tipo de proceso. */
  private async contextoEspecialista(
    conversacion: IaConversacion,
    especialidad: Especialidad,
    historial: MensajeContexto[],
    documentoIds: string[],
    textosDocumentos: string[],
  ): Promise<ContextoChat> {
    const preguntas = historial.filter((m) => m.rol === "abogado").map((m) => m.texto);
    const articulos = await articulosDeEspecialidad(this.normas, especialidad, preguntas.at(-1) ?? "", [
      ...preguntas.slice(0, -1),
      ...textosDocumentos,
    ]);
    let tipoProceso: string | null = null;
    if (conversacion.casoId) {
      const caso = await this.casos.findOne({ where: { id: conversacion.casoId }, relations: { areaDerecho: true } });
      tipoProceso = caso?.areaDerecho?.nombre ?? null;
    }
    return { tipo: "chat", especialidad: especialidad.clave, historial, articulos, tipoProceso, documentoIds };
  }

  /* ------------------------------------------------------------------ */
  /* Vínculos y requisitos                                              */
  /* ------------------------------------------------------------------ */

  /**
   * Registra en la conversación que el abogado lanzó una acción sugerida (análisis, flujo de redacción, borrador,
   * revisión crítica o admisión). La acción ya la ejecutó él por la ruta correspondiente: aquí solo queda el rastro. 404 si el recurso no
   * es del caso de la conversación (o de su abogado, en una admisión).
   */
  async vincular(conversacionId: string, dto: VincularDto, alcance: Alcance, usuarioId: string): Promise<MensajeVista> {
    const conversacion = await this.cargar(conversacionId, alcance);
    const { tipo, referenciaId } = dto;
    if (tipo === "admision") {
      // La admisión en curso o el caso ya confirmado a partir de ella, siempre del abogado de la conversación.
      const dueno = await this.duenoDe(conversacion);
      const existe = !!dueno && (await this.casos.exists({ where: { id: referenciaId, abogadoId: dueno } }));
      if (!existe) throw new NotFoundException("Admisión no encontrada");
    } else {
      if (!conversacion.casoId) {
        throw new BadRequestException("Esta conversación no tiene caso: solo puede vincular una admisión");
      }
      const tabla = {
        analisis: "ia_analisis",
        flujo: "ia_flujos",
        borrador: "ia_borradores",
        revision: "ia_revisiones",
      }[tipo];
      const filas: unknown[] = await this.dataSource.query(`SELECT 1 FROM ${tabla} WHERE id = $1 AND caso_id = $2`, [
        referenciaId,
        conversacion.casoId,
      ]);
      if (filas.length === 0) throw new NotFoundException("El recurso no es de este caso");
    }
    const mensaje = await this.mensajes.save(
      this.mensajes.create({
        conversacionId,
        rol: "accion",
        textoAnonimo: null,
        contenido: null,
        citas: null,
        especialidad: null,
        estado: "listo",
        errorCodigo: null,
        tareaId: null,
        referenciaTipo: tipo,
        referenciaId,
        creadoPorUsuarioId: usuarioId,
      }),
    );
    const titulo = conversacion.titulo === TITULO_POR_DEFECTO ? { titulo: TITULO_DE_ACCION[tipo] } : {};
    await this.conversaciones.update({ id: conversacionId }, { updatedAt: new Date(), ...titulo });
    await this.auditar(usuarioId, conversacion.casoId, "vincular_accion", mensaje.id);
    return this.aVistaMensaje(mensaje, await this.contextoDeVista(conversacion));
  }

  /** Requisitos para elaborar un escrito (sin IA): ver `requisitos-escrito.ts`. 404 si el caso no es del abogado. */
  async requisitos(casoId: string, tipoEscrito: TipoEscritoRequisitos, alcance: Alcance): Promise<ResultadoRequisitos> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const caso = await this.casos.findOneOrFail({ where: { id: casoId } });
    const documentos: { id: string; nombre: string; tipo: string; estado: string }[] = await this.dataSource.query(
      `SELECT d.id, d.nombre_archivo AS nombre, d.tipo_documento AS tipo, COALESCE(a.estado, 'sin_anonimizar') AS estado
         FROM caso_documentos d LEFT JOIN anonimizaciones a ON a.documento_id = d.id
        WHERE d.caso_id = $1 ORDER BY d.created_at`,
      [casoId],
    );
    const datos: DatosRequisitos = {
      juzgado: caso.juzgado,
      nurej: caso.nurej,
      clienteId: caso.clienteId,
      areaDerechoId: caso.areaDerechoId,
      descripcion: caso.descripcion,
      documentos: documentos.map((d) => ({
        id: d.id,
        nombre: d.nombre,
        tipoDocumento: d.tipo,
        revisado: d.estado === "revisado",
      })),
    };
    return evaluarRequisitos(tipoEscrito, datos);
  }

  /* ------------------------------------------------------------------ */
  /* Orquestación                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Cierra el mensaje del asistente cuyo paso (tarea) terminó. Recepcionista: fija la especialidad y encola el
   * especialista (o responde que no está disponible). Especialista: verifica las citas y deja la respuesta. Sin efecto
   * si el mensaje ya no está `procesando` con esa tarea.
   */
  async avanzar(tareaId: string): Promise<void> {
    const tarea = await this.tareas.findOne({ where: { id: tareaId } });
    if (!tarea || !tarea.conversacionId) return;
    const mensaje = await this.mensajes.findOne({ where: { tareaId, estado: "procesando", rol: "asistente" } });
    if (!mensaje) return;
    if (tarea.estado === "fallida") {
      await this.cerrarFallido(mensaje.id, tareaId, tarea.errorCodigo ?? "error_proveedor");
      return;
    }
    if (tarea.estado !== "completada") return;
    const conversacion = await this.conversaciones.findOne({ where: { id: tarea.conversacionId } });
    if (!conversacion) return;
    if (tarea.agente === "recepcionista") await this.alTerminarRecepcion(tarea, mensaje, conversacion);
    else await this.alTerminarEspecialista(tarea, mensaje, conversacion);
  }

  private async alTerminarRecepcion(tarea: IaTarea, mensaje: IaMensaje, conversacion: IaConversacion): Promise<void> {
    if (!esSalidaRecepcionista(tarea.resultado) || !esContextoChat(tarea.contexto)) {
      await this.cerrarFallido(mensaje.id, tarea.id, "salida_invalida");
      return;
    }
    const origen = tarea.contexto;
    // Si el abogado fijó la especialidad mientras tanto, manda la suya.
    const especialidad =
      especialidadDisponible(conversacion.especialidad) ?? especialidadDisponible(tarea.resultado.especialidad);
    const agente = especialidad?.agente;
    if (!especialidad || !agente) {
      await this.cerrarConContenido(mensaje.id, tarea.id, CONTENIDO_FUERA_DE_ALCANCE, [], null);
      return;
    }
    let contexto: ContextoChat;
    try {
      const textosDocumentos: string[] = [];
      for (const documentoId of origen.documentoIds) {
        textosDocumentos.push(await this.guardia.verificar(conversacion.casoId as string, documentoId));
      }
      const historial = await this.construirHistorial(conversacion.id, new Set(conversacion.seudonimosEnviados), null);
      contexto = await this.contextoEspecialista(conversacion, especialidad, historial, origen.documentoIds, textosDocumentos);
    } catch (error) {
      const codigo = error instanceof GuardiaBloqueoError ? error.codigo : "error_interno";
      await this.cerrarFallido(mensaje.id, tarea.id, codigo);
      return;
    }
    await this.dataSource.transaction(async (em) => {
      const filas: { id: string }[] = await em.query(
        "SELECT id FROM ia_mensajes WHERE id = $1 AND estado = 'procesando' AND tarea_id = $2 FOR UPDATE",
        [mensaje.id, tarea.id],
      );
      if (filas.length === 0) return; // otro avance ya lo resolvió
      const nueva = await em.save(
        em.create(IaTarea, {
          casoId: conversacion.casoId,
          conversacionId: conversacion.id,
          agente,
          documentoIds: contexto.documentoIds,
          estado: "en_cola",
          promptVersion: etiquetaVersion(agente),
          resultado: null,
          errorCodigo: null,
          intentos: 0,
          escenario: tarea.escenario,
          seudonimosEnviados: [],
          creadoPorUsuarioId: tarea.creadoPorUsuarioId,
          contexto,
        }),
      );
      await em.update(IaMensaje, { id: mensaje.id }, { tareaId: nueva.id, especialidad: especialidad.clave });
      await em.query(
        "UPDATE ia_conversaciones SET especialidad = COALESCE(especialidad, $2), updated_at = CURRENT_TIMESTAMP WHERE id = $1",
        [conversacion.id, especialidad.clave],
      );
    });
  }

  private async alTerminarEspecialista(tarea: IaTarea, mensaje: IaMensaje, conversacion: IaConversacion): Promise<void> {
    if (!esSalidaEspecialista(tarea.resultado)) {
      await this.cerrarFallido(mensaje.id, tarea.id, "salida_invalida");
      return;
    }
    const salida = unirApartados(tarea.resultado);
    let citas: CitaVerificada[];
    try {
      citas = await verificarCitas(this.normas, salida.citas, textoDeEspecialista(salida));
    } catch {
      this.logger.warn(`No se pudieron verificar las citas del mensaje ${mensaje.id}`);
      await this.cerrarFallido(mensaje.id, tarea.id, "salida_invalida");
      return;
    }
    await this.cerrarConContenido(mensaje.id, tarea.id, salida, citas, conversacion.especialidad);
    await this.conversaciones.update({ id: conversacion.id }, { updatedAt: new Date() });
  }

  private async cerrarConContenido(
    mensajeId: string,
    tareaId: string,
    contenido: SalidaEspecialista,
    citas: CitaVerificada[],
    especialidad: string | null,
  ): Promise<void> {
    await this.dataSource.query(
      `UPDATE ia_mensajes SET estado = 'listo', contenido = $3::jsonb, citas = $4::jsonb,
              especialidad = COALESCE($5, especialidad), error_codigo = NULL
        WHERE id = $1 AND estado = 'procesando' AND tarea_id = $2`,
      [mensajeId, tareaId, JSON.stringify(contenido), JSON.stringify(citas), especialidad],
    );
  }

  private async cerrarFallido(mensajeId: string, tareaId: string, codigo: string): Promise<void> {
    await this.dataSource.query(
      `UPDATE ia_mensajes SET estado = 'fallido', error_codigo = $3
        WHERE id = $1 AND estado = 'procesando' AND tarea_id = $2`,
      [mensajeId, tareaId, codigo.slice(0, 40)],
    );
    this.logger.warn(`Mensaje ${mensajeId} fallido: ${codigo}`);
  }

  /**
   * Al arrancar y cada 30 s: cierra los mensajes cuya tarea ya terminó, los que perdieron su tarea y los que llevan
   * demasiado sin avanzar. Ninguno se queda `procesando` para siempre.
   */
  async retomar(): Promise<void> {
    if (this.revisando) return;
    this.revisando = true;
    try {
      const terminadas: { id: string }[] = await this.dataSource.query(
        `SELECT t.id FROM ia_mensajes m JOIN ia_tareas t ON t.id = m.tarea_id
          WHERE m.estado = 'procesando' AND t.estado IN ('completada', 'fallida')`,
      );
      for (const t of terminadas) {
        try {
          await this.avanzar(t.id);
        } catch {
          this.logger.warn(`No se pudo cerrar el mensaje de la tarea de chat ${t.id}`);
        }
      }
      await this.dataSource.query(
        `UPDATE ia_mensajes SET estado = 'fallido', error_codigo = 'tarea_perdida'
          WHERE estado = 'procesando'
            AND (tarea_id IS NULL OR NOT EXISTS (SELECT 1 FROM ia_tareas t WHERE t.id = ia_mensajes.tarea_id))`,
      );
      await this.dataSource.query(
        `UPDATE ia_tareas SET estado = 'fallida', error_codigo = 'tiempo_agotado'
          WHERE estado IN ('en_cola', 'procesando') AND id IN (
            SELECT tarea_id FROM ia_mensajes
             WHERE estado = 'procesando' AND tarea_id IS NOT NULL AND created_at < LOCALTIMESTAMP - make_interval(secs => $1))`,
        [TOPE_MENSAJE_PROCESANDO_MS / 1000],
      );
      await this.dataSource.query(
        `UPDATE ia_mensajes SET estado = 'fallido', error_codigo = 'tiempo_agotado'
          WHERE estado = 'procesando' AND created_at < LOCALTIMESTAMP - make_interval(secs => $1)`,
        [TOPE_MENSAJE_PROCESANDO_MS / 1000],
      );
    } catch {
      this.logger.warn("No se pudieron revisar los mensajes de chat en curso; se reintenta en 30 s");
    } finally {
      this.revisando = false;
    }
  }

  /* ------------------------------------------------------------------ */
  /* Vistas (rehidratación solo aquí, para el dueño)                    */
  /* ------------------------------------------------------------------ */

  private registrarRechazo(usuarioId: string): void {
    const ahora = Date.now();
    const lista = (this.intentosRechazados.get(usuarioId) ?? []).filter((t) => ahora - t < HORA_MS);
    lista.push(ahora);
    this.intentosRechazados.set(usuarioId, lista);
  }

  /** 429 `demasiados_intentos` si el usuario acumuló demasiados rechazos 409/422 en la última hora. */
  private comprobarIntentos(usuarioId: string): void {
    const ahora = Date.now();
    const lista = (this.intentosRechazados.get(usuarioId) ?? []).filter((t) => ahora - t < HORA_MS);
    this.intentosRechazados.set(usuarioId, lista);
    if (lista.length >= MAX_INTENTOS_RECHAZADOS_POR_HORA) {
      throw demasiados("demasiados_intentos", "Demasiados intentos rechazados: espera antes de volver a intentarlo");
    }
  }

  /** 404 si la conversación no existe o es de otro abogado (el admin ve todas). */
  private async cargar(id: string, alcance: Alcance): Promise<IaConversacion> {
    const conversacion = await this.conversaciones.findOne({ where: { id } });
    if (!conversacion) throw new NotFoundException("Conversación no encontrada");
    // Con caso, manda el abogado ACTUAL del caso (si se reasigna, la conversación pasa con él); sin caso, su dueño.
    if (alcance && (await this.duenoDe(conversacion)) !== alcance) throw new NotFoundException("Conversación no encontrada");
    return conversacion;
  }

  /** Abogado que puede ver la conversación: el del caso (si lo tiene) o su dueño. */
  private async duenoDe(conversacion: IaConversacion): Promise<string | null> {
    if (!conversacion.casoId) return conversacion.abogadoId;
    const caso = await this.casos.findOne({ where: { id: conversacion.casoId }, select: { id: true, abogadoId: true } });
    return caso?.abogadoId ?? null;
  }

  private async auditar(usuarioId: string, casoId: string | null, resultado: string, referenciaId: string): Promise<void> {
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId,
      agente: "agente",
      proveedor: leerConfigIa(this.config).proveedor,
      referenciaId,
      resultado,
    });
  }

  private async contextoDeVista(conversacion: IaConversacion): Promise<ContextoVista> {
    const inverso = conversacion.casoId
      ? await this.anonimizacion.mapaInverso(conversacion.casoId)
      : new Map<string, string>();
    return { inverso, enviados: new Set(conversacion.seudonimosEnviados ?? []) };
  }

  private async aVistaConversacion(conversacion: IaConversacion): Promise<ConversacionVista> {
    const filas = await this.mensajes.find({
      where: { conversacionId: conversacion.id },
      order: { createdAt: "DESC" },
      take: MAX_MENSAJES_VISTA,
    });
    const ctx = await this.contextoDeVista(conversacion);
    const mensajes: MensajeVista[] = [];
    for (const m of ordenarMensajes(filas)) mensajes.push(await this.aVistaMensaje(m, ctx));
    const titulo = String(rehidratar(conversacion.titulo, ctx.inverso, ctx.enviados).valor);
    return { id: conversacion.id, titulo, casoId: conversacion.casoId, especialidad: conversacion.especialidad, mensajes };
  }

  private async aVistaMensaje(m: IaMensaje, ctx: ContextoVista): Promise<MensajeVista> {
    const advertencias: string[] = [];
    let texto: string | null = null;
    let respuesta: RespuestaVista | null = null;
    if (m.rol === "abogado" && m.textoAnonimo !== null) {
      texto = String(rehidratar(m.textoAnonimo, ctx.inverso, ctx.enviados).valor);
    } else if (m.rol === "asistente" && esSalidaEspecialista(m.contenido)) {
      const r = rehidratar(m.contenido, ctx.inverso, ctx.enviados);
      const c = r.valor as SalidaEspecialista;
      respuesta = {
        texto: c.respuesta,
        faltantes: c.faltantes,
        fuentesNoVerificables: c.fuentesNoVerificables,
        accionSugerida: c.accionSugerida,
        confianza: c.confianza,
      };
      if (r.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    const citas = m.citas ?? [];
    if (citas.some((c) => c.estado !== "verificada")) advertencias.push(ADVERTENCIA_CITAS_CHAT);
    return {
      id: m.id,
      rol: m.rol,
      estado: m.estado,
      errorCodigo: m.errorCodigo,
      especialidad: m.especialidad,
      createdAt: m.createdAt,
      texto,
      respuesta,
      citas,
      citasACuidar: citas.filter((c) => c.estado !== "verificada"),
      referencia:
        m.referenciaTipo && m.referenciaId
          ? { tipo: m.referenciaTipo, id: m.referenciaId, estado: await this.estadoDeReferencia(m.referenciaTipo, m.referenciaId) }
          : null,
      advertencias,
    };
  }

  /** Estado actual del recurso al que apunta un vínculo (`eliminado` si ya no existe). */
  private async estadoDeReferencia(tipo: TipoReferencia, id: string): Promise<string> {
    const consulta: Record<TipoReferencia, string> = {
      analisis: "SELECT estado FROM ia_analisis WHERE id = $1",
      flujo: "SELECT estado FROM ia_flujos WHERE id = $1",
      borrador: "SELECT estado FROM ia_borradores WHERE id = $1",
      revision: "SELECT estado FROM ia_revisiones WHERE id = $1",
      admision: "SELECT CASE WHEN estado = 'admision' THEN 'pendiente' ELSE 'confirmada' END AS estado FROM casos WHERE id = $1",
    };
    const filas: { estado: string }[] = await this.dataSource.query(consulta[tipo], [id]);
    if (filas[0]) return filas[0].estado;
    if (tipo === "admision") {
      // Una admisión cerrada por pasos (documentos pasados a otro caso, o solo cliente) ya no tiene fila: se sabe por el rastro.
      const rastro: { resultado: string }[] = await this.dataSource.query(
        `SELECT resultado FROM ia_auditoria WHERE caso_id = $1 AND resultado IN ('confirmar_pasos', 'cerrar_admision')
          ORDER BY fecha DESC LIMIT 1`,
        [id],
      );
      if (rastro[0]) return rastro[0].resultado === "confirmar_pasos" ? "confirmada" : "cerrada";
    }
    return "eliminado";
  }
}
