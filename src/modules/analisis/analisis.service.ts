import {
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  PayloadTooLargeException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, In, IsNull, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { IaAnalisis } from "../../entities/ia-analisis.entity";
import { CitaVerificada } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { DocumentosService } from "../documentos/documentos.service";
import { etiquetaVersion } from "../ia/agentes";
import { escenarioDeCabecera } from "../ia/escenario";
import { GuardiaBloqueoError, GuardiaEnvioService } from "../ia/guardia-envio.service";
import { IaAuditoriaService } from "../ia/ia-auditoria.service";
import { IaColaService } from "../ia/ia-cola.service";
import { leerConfigIa, MAX_CARACTERES_TAREA, MAX_TAREAS_ACTIVAS_USUARIO } from "../ia/ia-config";
import { ADVERTENCIA_DATOS_AJENOS, excepcionDeGuardia } from "../ia/ia.service";
import {
  ContextoAnalisis,
  MAX_VUELTAS,
  SalidaAnalista,
  textoDeAnalisis,
  TIPOS_RESPUESTA,
  Urgencia,
  URGENCIAS,
} from "../ia/redaccion-tipos";
import { rehidratar, seudonimosEn } from "../ia/rehidratar";
import { NormasService } from "../normas/normas.service";
import { asegurarCasoDeAnalisis, asegurarCasoDeRedaccion } from "../redaccion/acceso";
import { recuperarArticulos } from "../redaccion/articulos";
import { MAX_INSTRUCCIONES } from "../redaccion/dto/redaccion.dto";
import { TOPE_FLUJO_SIN_AVANCE_MS } from "../redaccion/orquestador.service";
import { FlujoPreparado, RedaccionService } from "../redaccion/redaccion.service";
import { textoDeCita, verificarCitas } from "../redaccion/verificador-citas";
import {
  AnalisisProgreso,
  AnalisisResumen,
  AnalisisVista,
  CrearAnalisisDto,
  FlujoProgreso,
  OpcionesAnalisis,
} from "./dto/analisis.dto";

const INTERVALO_REVISION_MS = 30_000;
/** Un análisis `en_curso` sin avanzar durante tanto tiempo (el doble del tope de un flujo) pasa a `fallido`. */
export const TOPE_ANALISIS_SIN_AVANCE_MS = 2 * TOPE_FLUJO_SIN_AVANCE_MS;
/** Análisis que lista `GET .../documentos/:documentoId/analisis`. */
const MAX_LISTADO = 50;

export const ADVERTENCIA_RESPUESTA_NO_INICIADA =
  "No se pudo iniciar la respuesta propuesta: puedes crear el borrador a mano desde «Borradores con IA»";
export const ADVERTENCIA_RESPUESTA_FALLIDA =
  "La respuesta propuesta no se pudo completar: puedes crear el borrador a mano desde «Borradores con IA»";
export const ADVERTENCIA_PUNTOS_DESCARTADOS =
  "Se descartaron sugerencias de respuesta que mencionaban datos que no estaban en el documento";
export const ADVERTENCIA_CITAS_ANALISIS =
  "Hay normas citadas sin verificar o derogadas: confírmalas contra la norma oficial antes de usarlas";

/** Usuario que lanza el análisis; la llamada sin HTTP (WhatsApp, más adelante) pasa lo mismo que el controlador. */
export interface UsuarioAnalisis {
  id: string;
  /** `undefined` = admin (sin filtro); si no, el id del abogado dueño de los datos. */
  alcance: Alcance;
}

function demasiados(codigo: string, message: string): HttpException {
  return new HttpException(
    { statusCode: 429, error: "Too Many Requests", message, codigo },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

/** Código de un error HTTP con `codigo` (los 422 y 429 de la guardia y de los límites); si no, un código genérico. */
function codigoDe(error: unknown): string {
  if (error instanceof HttpException) {
    const r = error.getResponse();
    if (r !== null && typeof r === "object" && "codigo" in r && typeof (r as { codigo: unknown }).codigo === "string") {
      return (r as { codigo: string }).codigo.slice(0, 40);
    }
  }
  return "error_interno";
}

/** Nombre de la clase del error, para el registro (nunca su mensaje: podría llevar contenido). */
function nombreDe(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

const esTexto = (v: unknown): v is string => typeof v === "string";
const esListaDeTextos = (v: unknown): v is string[] => Array.isArray(v) && v.every(esTexto);
const esObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);
const esListaDe = (v: unknown, ok: (x: Record<string, unknown>) => boolean): boolean =>
  Array.isArray(v) && v.every((x) => esObjeto(x) && ok(x));

/** El resultado guardado tiene todos los campos que usan `textoDeAnalisis`, la verificación de citas y la vista. */
export function esSalidaAnalista(v: unknown): v is SalidaAnalista {
  if (!esObjeto(v)) return false;
  const p = v.perspectivas;
  const r = v.respuestaSugerida;
  if (!esObjeto(p) || !esObjeto(r)) return false;
  const ab = p.abogado;
  const co = p.contraparte;
  const ju = p.juez;
  if (!esObjeto(ab) || !esObjeto(co) || !esObjeto(ju)) return false;
  return (
    esTexto(v.tipoDocumento) &&
    esTexto(v.resumen) &&
    esListaDeTextos(v.peticiones) &&
    esListaDe(v.plazos, (x) => esTexto(x.descripcion) && esTexto(x.plazo) && (x.fundamento === null || esTexto(x.fundamento))) &&
    esListaDe(v.normasCitadas, (x) => esTexto(x.norma) && esTexto(x.articulo) && (x.explicacion === undefined || esTexto(x.explicacion))) &&
    esListaDe(v.vicios, (x) => esTexto(x.descripcion) && esTexto(x.gravedad)) &&
    esListaDeTextos(ab.fortalezas) &&
    esListaDeTextos(ab.debilidades) &&
    esListaDeTextos(ab.estrategia) &&
    esListaDeTextos(co.argumentosProbables) &&
    esListaDeTextos(ju.observaciones) &&
    esListaDeTextos(ju.riesgos) &&
    esTexto(r.tipoEscrito) &&
    esListaDeTextos(r.puntosClave) &&
    esTexto(v.urgencia)
  );
}

function urgenciaDe(resultado: unknown): Urgencia | null {
  if (resultado !== null && typeof resultado === "object" && "urgencia" in resultado) {
    const u = (resultado as { urgencia: unknown }).urgencia;
    return (URGENCIAS as readonly unknown[]).includes(u) ? (u as Urgencia) : null;
  }
  return null;
}

/**
 * Sugerencias para la respuesta: los puntos clave del analista (salida anónima de la IA sobre un documento de la otra
 * parte). NO son instrucciones del abogado: viajan en el bloque de datos `analisis` del flujo. Se descartan los que
 * mencionan un seudónimo que no estaba en el documento (uno inventado); nunca pasan a ser «enviados».
 */
export function puntosDeAnalisis(
  puntos: string[],
  permitidos: ReadonlySet<string>,
): { texto: string | null; descartados: number } {
  const limpios = puntos.map((p) => p.replace(/\s+/g, " ").trim()).filter((p) => p.length > 0);
  const validos = limpios.filter((p) => seudonimosEn(p).every((s) => permitidos.has(s)));
  let texto = "";
  for (const p of validos) {
    const siguiente = texto ? `${texto}\n- ${p}` : `- ${p}`;
    if (siguiente.length > MAX_INSTRUCCIONES) break;
    texto = siguiente;
  }
  return { texto: texto || null, descartados: limpios.length - validos.length };
}

/**
 * Análisis del documento recibido (Fase 8). Crea la tarea del agente `analista` (por la cola de la Fase 5: guardia,
 * auditoría, tope, reintentos) y, al terminar, encadena el flujo de redacción de la Fase 7 con los puntos clave como
 * instrucciones. Todo lo que viene de la IA se guarda anonimizado; se rehidrata aquí, solo al responder al abogado
 * del caso (o al admin).
 *
 * `analizarDocumento` se puede llamar sin HTTP (WhatsApp, más adelante): hace las mismas comprobaciones.
 */
@Injectable()
export class AnalisisService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AnalisisService.name);
  private temporizador: NodeJS.Timeout | null = null;
  private revisando = false;

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly anonimizacion: AnonimizacionService,
    private readonly guardia: GuardiaEnvioService,
    private readonly auditoria: IaAuditoriaService,
    private readonly cola: IaColaService,
    private readonly normas: NormasService,
    private readonly redaccion: RedaccionService,
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(IaAnalisis) private readonly analisis: Repository<IaAnalisis>,
    @InjectRepository(IaFlujo) private readonly flujos: Repository<IaFlujo>,
    @InjectRepository(IaTarea) private readonly tareas: Repository<IaTarea>,
  ) {}

  onModuleInit(): void {
    this.cola.registrarAlTerminarAnalisis((tarea) => this.avanzar(tarea.id));
    void this.retomar();
    this.temporizador = setInterval(() => void this.retomar(), INTERVALO_REVISION_MS);
    this.temporizador.unref();
  }

  onModuleDestroy(): void {
    if (this.temporizador) clearInterval(this.temporizador);
    this.temporizador = null;
  }

  /* ------------------------------------------------------------------ */
  /* Crear                                                              */
  /* ------------------------------------------------------------------ */

  /** `POST /casos/:casoId/documentos/:documentoId/analisis`: valida la cabecera de pruebas y llama a `analizarDocumento`. */
  crear(
    casoId: string,
    documentoId: string,
    dto: CrearAnalisisDto,
    alcance: Alcance,
    usuarioId: string,
    cabeceraEscenario?: string | string[],
  ): Promise<AnalisisVista> {
    const escenario = escenarioDeCabecera(this.config, cabeceraEscenario);
    return this.analizarDocumento(casoId, documentoId, { id: usuarioId, alcance }, {
      proponerRespuesta: dto.proponerRespuesta ?? true,
      escenario,
    });
  }

  /**
   * Lanza el análisis de un documento revisado del caso. 404 (caso, documento o admisión ajenos), 422 de la guardia,
   * 413 si el texto es demasiado largo, 429 (`analisis_en_curso` o `demasiadas_tareas`).
   */
  async analizarDocumento(
    casoId: string,
    documentoId: string,
    usuario: UsuarioAnalisis,
    opciones: OpcionesAnalisis = {},
  ): Promise<AnalisisVista> {
    const escenario = opciones.escenario ?? null;
    // Una admisión (documento recién subido, sin caso) se analiza igual, pero sin respuesta propuesta: la redacción
    // solo aplica a casos confirmados.
    const { esAdmision } = await asegurarCasoDeAnalisis(this.casos, casoId, usuario.alcance);
    const proponerRespuesta = esAdmision ? false : (opciones.proponerRespuesta ?? true);
    await this.documentos.asegurarDocumento(casoId, documentoId, usuario.alcance);
    const proveedor = leerConfigIa(this.config).proveedor;
    let texto: string;
    try {
      texto = await this.guardia.verificar(casoId, documentoId);
    } catch (error) {
      if (error instanceof GuardiaBloqueoError) {
        await this.auditoria.registrar({
          tareaId: null,
          usuarioId: usuario.id,
          casoId,
          agente: "analista",
          proveedor,
          promptVersion: etiquetaVersion("analista"),
          resultado: error.codigo,
        });
        throw excepcionDeGuardia(error);
      }
      throw error;
    }
    if (texto.length > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }

    // Contexto del analista: área de derecho del catálogo y artículos del corpus (ambos públicos).
    const caso = await this.casos.findOneOrFail({ where: { id: casoId }, relations: { areaDerecho: true } });
    const contexto: ContextoAnalisis = {
      tipoProceso: caso.areaDerecho?.nombre ?? null,
      articulos: await recuperarArticulos(this.normas, "otro", [texto]),
    };

    // Un análisis cuyo flujo ya terminó no debe bloquear uno nuevo (después de la guardia y del tamaño).
    await this.cerrarPendientesDelDocumento(documentoId);
    const analisis = await this.dataSource.transaction(async (em) => {
      // Un análisis en curso por documento: el candado evita que dos peticiones simultáneas se cuelen.
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_analisis_doc:${documentoId}`]);
      if (await em.exists(IaAnalisis, { where: { documentoId, estado: "en_curso" } })) {
        throw demasiados("analisis_en_curso", "Este documento ya se está analizando: espera a que termine");
      }
      // Cuentan con el máximo de tareas activas por usuario de la Fase 5 (mismo candado que `IaService.crear`).
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_tareas:${usuario.id}`]);
      const activas = await em.count(IaTarea, {
        where: { creadoPorUsuarioId: usuario.id, conversacionId: IsNull(), estado: In(["en_cola", "procesando"]) },
      });
      if (activas >= MAX_TAREAS_ACTIVAS_USUARIO) {
        throw demasiados(
          "demasiadas_tareas",
          `Ya tienes ${MAX_TAREAS_ACTIVAS_USUARIO} tareas de IA en curso: espera a que termine alguna`,
        );
      }
      const tarea = await em.save(
        em.create(IaTarea, {
          casoId,
          agente: "analista",
          documentoIds: [documentoId],
          estado: "en_cola",
          promptVersion: etiquetaVersion("analista"),
          resultado: null,
          errorCodigo: null,
          intentos: 0,
          escenario,
          seudonimosEnviados: [],
          creadoPorUsuarioId: usuario.id,
          contexto,
        }),
      );
      return em.save(
        em.create(IaAnalisis, {
          casoId,
          documentoId,
          tareaId: tarea.id,
          flujoId: null,
          proponerRespuesta,
          estado: "en_curso",
          errorCodigo: null,
          respuestaCodigo: null,
          citas: [],
          creadoPor: usuario.id,
        }),
      );
    });
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId: usuario.id,
      casoId,
      agente: "analista",
      proveedor,
      promptVersion: etiquetaVersion("analista"),
      referenciaId: analisis.id,
      resultado: "crear_analisis",
    });
    this.logger.log(`Análisis ${analisis.id} creado para el documento ${documentoId} del caso ${casoId}`);
    return this.aVista(analisis);
  }

  /* ------------------------------------------------------------------ */
  /* Consultas                                                          */
  /* ------------------------------------------------------------------ */

  async listar(casoId: string, documentoId: string, alcance: Alcance, usuarioId: string): Promise<AnalisisResumen[]> {
    await asegurarCasoDeAnalisis(this.casos, casoId, alcance);
    await this.documentos.asegurarDocumento(casoId, documentoId, alcance);
    await this.cerrarPendientesDelDocumento(documentoId);
    const filas = await this.analisis.find({ where: { casoId, documentoId }, order: { createdAt: "DESC" }, take: MAX_LISTADO });
    const ids = filas.map((f) => f.tareaId).filter((x): x is string => !!x);
    const tareas = ids.length > 0 ? await this.tareas.find({ where: { id: In(ids) }, select: { id: true, resultado: true } }) : [];
    const urgencias = new Map(tareas.map((t) => [t.id, urgenciaDe(t.resultado)]));
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId,
      agente: "analista",
      proveedor: leerConfigIa(this.config).proveedor,
      referenciaId: documentoId,
      resultado: "listar_analisis",
    });
    return filas.map((f) => ({
      id: f.id,
      estado: f.estado,
      urgencia: f.tareaId ? (urgencias.get(f.tareaId) ?? null) : null,
      createdAt: f.createdAt,
    }));
  }

  async obtener(casoId: string, analisisId: string, alcance: Alcance, usuarioId: string): Promise<AnalisisVista> {
    await asegurarCasoDeAnalisis(this.casos, casoId, alcance);
    const fila = await this.analisis.findOne({ where: { id: analisisId, casoId } });
    if (!fila) throw new NotFoundException("Análisis no encontrado");
    const actual = await this.sincronizar(fila);
    const vista = await this.aVista(actual);
    // Solo se audita cuando se entrega el resultado (con datos reales): los sondeos de un análisis en curso no cuentan.
    if (vista.resultado !== null) {
      await this.auditoria.registrar({
        tareaId: null,
        usuarioId,
        casoId,
        agente: "analista",
        proveedor: leerConfigIa(this.config).proveedor,
        referenciaId: actual.id,
        resultado: "ver_analisis",
      });
    }
    return vista;
  }

  /* ------------------------------------------------------------------ */
  /* Orquestación                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Cierra el análisis cuya tarea del analista es `tareaId`, si esa tarea ya terminó: guarda las citas verificadas y,
   * si se pidió respuesta, crea el flujo de la Fase 7 en la MISMA transacción que marca el análisis (con la fila del
   * análisis bloqueada: sin duplicados). Si el flujo no puede crearse (429, guardia, escáner), el análisis queda
   * `completado` con `respuestaCodigo`. Sin efecto si el análisis ya no está en curso o ya tiene flujo.
   */
  async avanzar(tareaId: string): Promise<void> {
    const analisis = await this.analisis.findOne({ where: { tareaId, estado: "en_curso" } });
    if (!analisis || analisis.flujoId) return;
    const tarea = await this.tareas.findOne({ where: { id: tareaId } });
    if (!tarea) return;
    if (tarea.estado === "fallida") {
      await this.cerrarFallido(analisis.id, tarea.errorCodigo ?? "error_proveedor");
      return;
    }
    if (tarea.estado !== "completada") return;
    if (!esSalidaAnalista(tarea.resultado)) {
      this.logger.warn(`Análisis ${analisis.id} fallido: la tarea ${tarea.id} terminó sin un resultado válido`);
      await this.cerrarFallido(analisis.id, "error_proveedor");
      return;
    }
    const salida = tarea.resultado;
    // La verificación de citas consulta el corpus: se hace ANTES de tomar el bloqueo del análisis.
    let citas: CitaVerificada[];
    try {
      citas = await verificarCitas(this.normas, salida.normasCitadas, textoDeAnalisis(salida));
    } catch (error) {
      this.logger.warn(`Análisis ${analisis.id} fallido: no se pudieron verificar las citas (${nombreDe(error)})`);
      await this.cerrarFallido(analisis.id, "salida_invalida");
      return;
    }

    let preparado: FlujoPreparado | null = null;
    let motivo: string | null = null;
    let descartados = 0;
    const tipo = salida.respuestaSugerida.tipoEscrito;
    const usuarioId = analisis.creadoPor ?? tarea.creadoPorUsuarioId;
    if (analisis.proponerRespuesta) {
      if (!(TIPOS_RESPUESTA as readonly string[]).includes(tipo) || tipo === "ninguna") {
        motivo = "no_requerida";
      } else if (!usuarioId) {
        motivo = "sin_usuario";
      } else if (!(await this.tieneAcceso(usuarioId, analisis.casoId))) {
        // El creador ya no puede ver el caso (reasignado o borrado su acceso): no se encadena nada en su nombre.
        motivo = "sin_acceso";
      } else {
        const puntos = salida.respuestaSugerida.puntosClave;
        const { texto: sugerencias, descartados: n } = puntosDeAnalisis(puntos, new Set(tarea.seudonimosEnviados ?? []));
        descartados = n;
        if (puntos.length > 0 && !sugerencias) {
          motivo = "puntos_descartados";
        } else {
          try {
            preparado = await this.redaccion.prepararFlujoDelServidor({
              casoId: analisis.casoId,
              tipoEscrito: tipo as Exclude<SalidaAnalista["respuestaSugerida"]["tipoEscrito"], "ninguna">,
              documentoIds: [analisis.documentoId],
              analisisAnonimo: sugerencias,
              usuarioId,
              escenario: tarea.escenario,
            });
          } catch (error) {
            motivo = codigoDe(error);
            if (motivo === "error_interno") {
              this.logger.warn(`No se pudo preparar la respuesta del análisis ${analisis.id} (${nombreDe(error)})`);
            }
          }
        }
      }
    }

    const flujo = await this.dataSource.transaction(async (em) => {
      const bloqueo: { id: string }[] = await em.query(
        "SELECT id FROM ia_analisis WHERE id = $1 AND estado = 'en_curso' AND flujo_id IS NULL FOR UPDATE",
        [analisis.id],
      );
      if (bloqueo.length === 0) return undefined; // otro avance ya lo cerró o lo encadenó
      let creado: IaFlujo | null = null;
      if (preparado) {
        try {
          creado = await this.redaccion.insertarFlujo(em, preparado);
        } catch (error) {
          // 429 (flujo en curso, demasiados flujos): lanzado antes de escribir nada, la transacción sigue sana.
          if (!(error instanceof HttpException)) throw error;
          motivo = codigoDe(error);
        }
      }
      if (creado) {
        await em.update(IaAnalisis, { id: analisis.id }, { citas, flujoId: creado.id, respuestaCodigo: null, puntosDescartados: descartados });
      } else {
        await em.update(
          IaAnalisis,
          { id: analisis.id },
          { citas, estado: "completado", respuestaCodigo: analisis.proponerRespuesta ? motivo : null, puntosDescartados: descartados },
        );
      }
      return creado;
    });
    if (flujo && usuarioId) {
      try {
        await this.redaccion.auditarFlujoCreado(flujo, usuarioId, leerConfigIa(this.config).proveedor);
      } catch {
        this.logger.error(`No se pudo registrar la auditoría del flujo ${flujo.id}`);
      }
    }
  }

  /** Cierra un análisis `en_curso` cuyo flujo ya terminó (completado o fallido). Devuelve la fila actualizada. */
  async sincronizar(a: IaAnalisis): Promise<IaAnalisis> {
    if (a.estado !== "en_curso" || !a.flujoId) return a;
    const flujo = await this.flujos.findOne({ where: { id: a.flujoId } });
    let respuestaCodigo: string | null;
    if (!flujo) respuestaCodigo = "flujo_perdido";
    else if (flujo.estado === "en_curso") return a;
    else if (flujo.estado === "fallido") respuestaCodigo = flujo.errorCodigo ?? "error_proveedor";
    else if (flujo.estado === "completado") respuestaCodigo = null;
    else respuestaCodigo = "flujo_desconocido";
    await this.analisis.update({ id: a.id, estado: "en_curso" }, { estado: "completado", respuestaCodigo });
    return this.analisis.findOneOrFail({ where: { id: a.id } });
  }

  /** ¿El usuario que lanzó el análisis sigue pudiendo ver el caso? (admin: sí; abogado: solo el suyo). */
  private async tieneAcceso(usuarioId: string, casoId: string): Promise<boolean> {
    const filas: { rol: string; abogado_id: string | null }[] = await this.dataSource.query(
      `SELECT u.rol, a.id AS abogado_id FROM usuarios u LEFT JOIN abogados a ON a.usuario_id = u.id
        WHERE u.id = $1 AND u.activo = TRUE`,
      [usuarioId],
    );
    if (filas.length === 0) return false;
    const { rol, abogado_id: abogadoId } = filas[0];
    const alcance: Alcance = rol === "admin" ? undefined : (abogadoId ?? "");
    if (rol !== "admin" && !abogadoId) return false;
    try {
      await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
      return true;
    } catch {
      return false;
    }
  }

  private async cerrarPendientesDelDocumento(documentoId: string): Promise<void> {
    const pendientes = await this.analisis.find({ where: { documentoId, estado: "en_curso" } });
    for (const p of pendientes) await this.sincronizar(p);
  }

  private async cerrarFallido(id: string, codigo: string): Promise<void> {
    await this.analisis.update({ id, estado: "en_curso" }, { estado: "fallido", errorCodigo: codigo.slice(0, 40) });
    this.logger.warn(`Análisis ${id} fallido: ${codigo}`);
  }

  /**
   * Al arrancar y cada 30 s: cierra los análisis cuyo analista ya terminó, los que esperan un flujo ya terminado,
   * los que perdieron su tarea y los que llevan demasiado sin avanzar. Ninguno se queda `en_curso` para siempre.
   */
  async retomar(): Promise<void> {
    if (this.revisando) return;
    this.revisando = true;
    try {
      const terminadas: { id: string }[] = await this.dataSource.query(
        `SELECT t.id FROM ia_analisis a JOIN ia_tareas t ON t.id = a.tarea_id
          WHERE a.estado = 'en_curso' AND a.flujo_id IS NULL AND t.estado IN ('completada', 'fallida')`,
      );
      for (const t of terminadas) {
        try {
          await this.avanzar(t.id);
        } catch {
          this.logger.warn(`No se pudo cerrar el análisis de la tarea ${t.id}`);
        }
      }
      const conFlujo = await this.analisis.find({ where: { estado: "en_curso" } });
      for (const a of conFlujo.filter((x) => x.flujoId)) {
        try {
          await this.sincronizar(a);
        } catch {
          this.logger.warn(`No se pudo sincronizar el análisis ${a.id}`);
        }
      }
      await this.dataSource.query(
        `UPDATE ia_analisis SET estado = 'fallido', error_codigo = 'tarea_perdida', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso' AND flujo_id IS NULL
            AND (tarea_id IS NULL OR NOT EXISTS (SELECT 1 FROM ia_tareas t WHERE t.id = ia_analisis.tarea_id))`,
      );
      await this.dataSource.query(
        `UPDATE ia_analisis SET estado = 'fallido', error_codigo = 'tiempo_agotado', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso' AND updated_at < LOCALTIMESTAMP - make_interval(secs => $1)
            AND NOT EXISTS (SELECT 1 FROM ia_flujos f WHERE f.id = ia_analisis.flujo_id AND f.estado = 'en_curso')`,
        [TOPE_ANALISIS_SIN_AVANCE_MS / 1000],
      );
    } catch {
      this.logger.warn("No se pudieron revisar los análisis en curso; se reintenta en 30 s");
    } finally {
      this.revisando = false;
    }
  }

  /* ------------------------------------------------------------------ */

  /** Vista para el abogado: el resultado se rehidrata aquí, solo con los seudónimos enviados en la tarea. */
  private async aVista(a: IaAnalisis): Promise<AnalisisVista> {
    const tarea = a.tareaId ? await this.tareas.findOne({ where: { id: a.tareaId } }) : null;
    const flujo = a.flujoId ? await this.flujos.findOne({ where: { id: a.flujoId } }) : null;
    const advertencias: string[] = [];
    let resultado: SalidaAnalista | null = null;
    if (tarea && tarea.estado === "completada" && esSalidaAnalista(tarea.resultado)) {
      const inverso = await this.anonimizacion.mapaInverso(a.casoId);
      const r = rehidratar(tarea.resultado, inverso, new Set(tarea.seudonimosEnviados ?? []));
      resultado = r.valor as SalidaAnalista;
      // La explicación de una norma que no está verificada contra el corpus no se entrega (puede ser inventada).
      const verificadas = new Set(a.citas.filter((c) => c.estado === "verificada").map((c) => c.cita));
      resultado.normasCitadas = resultado.normasCitadas.map((n) => {
        if (n.explicacion === undefined) return n;
        if (verificadas.has(textoDeCita(n.norma, n.articulo))) return n;
        const { explicacion: _omitida, ...sinExplicacion } = n;
        return sinExplicacion;
      });
      if (r.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    if (a.citas.some((c) => c.estado !== "verificada")) advertencias.push(ADVERTENCIA_CITAS_ANALISIS);
    if (a.puntosDescartados > 0) advertencias.push(ADVERTENCIA_PUNTOS_DESCARTADOS);
    if (a.respuestaCodigo && a.respuestaCodigo !== "no_requerida") {
      advertencias.push(flujo ? ADVERTENCIA_RESPUESTA_FALLIDA : ADVERTENCIA_RESPUESTA_NO_INICIADA);
    }
    let flujoProgreso: FlujoProgreso | null = null;
    if (flujo) {
      const tareaFlujo = flujo.tareaActualId
        ? await this.tareas.findOne({ where: { id: flujo.tareaActualId }, select: { id: true, estado: true } })
        : null;
      flujoProgreso = {
        id: flujo.id,
        estado: flujo.estado,
        pasoActual: flujo.pasoActual,
        vuelta: flujo.vuelta,
        maxVueltas: MAX_VUELTAS,
        tareaEstado: tareaFlujo?.estado ?? null,
        errorCodigo: flujo.errorCodigo,
      };
    }
    const progreso: AnalisisProgreso = {
      etapa: a.estado !== "en_curso" ? "terminado" : flujo ? "respondiendo" : "analizando",
      tareaEstado: tarea?.estado ?? null,
      flujo: flujoProgreso,
    };
    return {
      id: a.id,
      casoId: a.casoId,
      documentoId: a.documentoId,
      estado: a.estado,
      errorCodigo: a.errorCodigo,
      proponerRespuesta: a.proponerRespuesta,
      respuestaCodigo: a.respuestaCodigo,
      urgencia: tarea ? urgenciaDe(tarea.resultado) : null,
      progreso,
      resultado,
      citas: a.citas,
      borradorId: flujo?.borradorId ?? null,
      advertencias,
      createdAt: a.createdAt,
      updatedAt: a.updatedAt,
    };
  }
}
