import { timingSafeEqual } from "node:crypto";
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
import { DataSource, In, IsNull, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { CitaVerificada, IaBorrador } from "../../entities/ia-borrador.entity";
import { IaFlujo } from "../../entities/ia-flujo.entity";
import { IaRevision } from "../../entities/ia-revision.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { DocumentosService } from "../documentos/documentos.service";
import { etiquetaVersion } from "../ia/agentes";
import { escenarioDeCabecera } from "../ia/escenario";
import { GuardiaBloqueoError, GuardiaEnvioService } from "../ia/guardia-envio.service";
import { IaAuditoriaService } from "../ia/ia-auditoria.service";
import { IaColaService } from "../ia/ia-cola.service";
import {
  leerConfigIa,
  MAX_CARACTERES_TAREA,
  MARGEN_BARRIDO_MS,
  TOPE_TOTAL_TAREA_MS,
} from "../ia/ia-config";
import { ADVERTENCIA_DATOS_AJENOS, excepcionDeGuardia } from "../ia/ia.service";
import {
  CitaDeclarada,
  ContenidoBorrador,
  ContextoRevision,
  esContextoRevision,
  REVISORES,
  SalidaRevisor,
  SEVERIDADES,
  textoDeBorrador,
  textoDeRevision,
} from "../ia/redaccion-tipos";
import { rehidratar } from "../ia/rehidratar";
import { extraerCitasDeTexto, sinCitasEnTexto } from "../normas/citas-en-texto";
import { NormasService } from "../normas/normas.service";
import { coincide } from "../normas/verificar-cita";
import { asegurarCasoDeRedaccion } from "../redaccion/acceso";
import { recuperarArticulos } from "../redaccion/articulos";
import { verificarCitas } from "../redaccion/verificador-citas";
import {
  ConteoSeveridades,
  CrearRevisionDto,
  OpcionesRevision,
  RevisionResumen,
  RevisionVista,
} from "./dto/revision.dto";

const INTERVALO_REVISION_MS = 30_000;
/** Una revisión `en_curso` sin terminar tras tanto tiempo (dos tareas seguidas más el margen del barrido) pasa a `fallido`. */
export const TOPE_REVISION_SIN_AVANCE_MS = 2 * TOPE_TOTAL_TAREA_MS + MARGEN_BARRIDO_MS;
/** Revisiones que lista `GET .../revisiones`. */
const MAX_LISTADO = 50;
/** Máximo de citas del texto revisado que se guardan para verificarlas al terminar. */
const MAX_CITAS_DEL_TEXTO = 60;

export const ADVERTENCIA_CITAS_REVISION =
  "Hay normas citadas sin verificar o derogadas: confírmalas contra la norma oficial antes de usarlas";

/** Usuario que lanza la revisión; la llamada sin HTTP (WhatsApp, más adelante) pasa lo mismo que el controlador. */
export interface UsuarioRevision {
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

function conflicto(codigo: string, message: string, extra: Record<string, unknown> = {}): ConflictException {
  return new ConflictException({ statusCode: 409, error: "Conflict", message, codigo, ...extra });
}

/** Comparación de huellas en tiempo constante (ambas son hexadecimales de 64 caracteres). */
function mismaHuella(esperada: string, recibida: string): boolean {
  const a = Buffer.from(esperada, "hex");
  const b = Buffer.from(recibida, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Nombre de la clase del error, para el registro (nunca su mensaje: podría llevar contenido). */
function nombreDe(error: unknown): string {
  return error instanceof Error ? error.name : typeof error;
}

const esTexto = (v: unknown): v is string => typeof v === "string";
const esListaDeTextos = (v: unknown): v is string[] => Array.isArray(v) && v.every(esTexto);
const esObjeto = (v: unknown): v is Record<string, unknown> => v !== null && typeof v === "object" && !Array.isArray(v);

/** El resultado guardado tiene todos los campos que usan `textoDeRevision`, el conteo y la vista. */
export function esSalidaRevisor(v: unknown): v is SalidaRevisor {
  if (!esObjeto(v)) return false;
  if (!esTexto(v.resumen) || !esTexto(v.veredicto) || !esListaDeTextos(v.fortalezas) || !Array.isArray(v.hallazgos)) return false;
  return v.hallazgos.every(
    (h) =>
      esObjeto(h) &&
      esTexto(h.descripcion) &&
      esTexto(h.sugerencia) &&
      (h.fragmento === undefined || esTexto(h.fragmento)) &&
      (SEVERIDADES as readonly unknown[]).includes(h.severidad) &&
      Array.isArray(h.revisores) &&
      h.revisores.every((r) => (REVISORES as readonly unknown[]).includes(r)),
  );
}

/** Cuántos hallazgos hay de cada severidad (solo números: seguro para listar sin rehidratar). */
export function contarSeveridades(resultado: unknown): ConteoSeveridades | null {
  if (!esSalidaRevisor(resultado)) return null;
  const conteo: ConteoSeveridades = { rojo: 0, amarillo: 0, verde: 0 };
  for (const h of resultado.hallazgos) conteo[h.severidad]++;
  return conteo;
}

/**
 * Revisión crítica (Fase 10). Crea la tarea del agente `revisor_critico` (por la cola de la Fase 5: guardia, auditoría,
 * tope, reintentos) sobre un borrador o un documento revisado del caso. Tres revisores independientes (catedrático,
 * abogado contrario y juez) y un coordinador clasifican los hallazgos en rojo, amarillo y verde. Todo lo que viene de la
 * IA se guarda anonimizado; se rehidrata aquí, solo al responder al abogado del caso (o al admin).
 */
@Injectable()
export class RevisionesService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(RevisionesService.name);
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
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(IaBorrador) private readonly borradores: Repository<IaBorrador>,
    @InjectRepository(IaFlujo) private readonly flujos: Repository<IaFlujo>,
    @InjectRepository(IaRevision) private readonly revisiones: Repository<IaRevision>,
    @InjectRepository(IaTarea) private readonly tareas: Repository<IaTarea>,
  ) {}

  onModuleInit(): void {
    this.cola.registrarAlTerminarRevision((tarea) => this.avanzar(tarea.id));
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

  /** `POST /casos/:casoId/revisiones`: valida la cabecera de pruebas y llama a `revisar`. */
  crear(
    casoId: string,
    dto: CrearRevisionDto,
    alcance: Alcance,
    usuarioId: string,
    cabeceraEscenario?: string | string[],
  ): Promise<RevisionVista> {
    const escenario = escenarioDeCabecera(this.config, cabeceraEscenario);
    return this.revisar(casoId, dto, { id: usuarioId, alcance }, { escenario });
  }

  /**
   * Lanza la revisión de un borrador o de un documento revisado del caso. 400 (ni uno ni los dos), 404 (caso, borrador o
   * documento ajenos, o admisión), 409 (`confirmar_anonimizacion` / `texto_cambio` si el borrador se editó a mano), 413,
   * 422 (guardia del documento o riesgo residual del texto), 429 (`revision_en_curso` o `demasiadas_tareas`).
   */
  async revisar(
    casoId: string,
    dto: CrearRevisionDto,
    usuario: UsuarioRevision,
    opciones: OpcionesRevision = {},
  ): Promise<RevisionVista> {
    if (!!dto.borradorId === !!dto.documentoId) {
      throw new BadRequestException("Indica el borrador o el documento que se revisa (solo uno de los dos)");
    }
    const escenario = opciones.escenario ?? null;
    await asegurarCasoDeRedaccion(this.casos, casoId, usuario.alcance);
    const proveedor = leerConfigIa(this.config).proveedor;
    const auditarBloqueo = (codigo: string): Promise<void> =>
      this.auditoria.registrar({
        tareaId: null,
        usuarioId: usuario.id,
        casoId,
        agente: "revisor_critico",
        proveedor,
        promptVersion: etiquetaVersion("revisor_critico"),
        resultado: codigo,
      });

    let texto: string;
    let tipoEscrito: string | null = null;
    let textoDelContexto: string | null = null;
    let sinEditar = false;
    let flujoOrigen: IaFlujo | null = null;
    if (dto.documentoId) {
      await this.documentos.asegurarDocumento(casoId, dto.documentoId, usuario.alcance);
      try {
        texto = await this.guardia.verificar(casoId, dto.documentoId);
      } catch (error) {
        if (error instanceof GuardiaBloqueoError) {
          await auditarBloqueo(error.codigo);
          throw excepcionDeGuardia(error);
        }
        throw error;
      }
    } else {
      try {
        await this.guardia.asegurarConsentimiento(casoId);
      } catch (error) {
        if (!(error instanceof GuardiaBloqueoError)) throw error;
        await auditarBloqueo(error.codigo);
        throw excepcionDeGuardia(error);
      }
      const borrador = await this.borradores.findOne({ where: { id: dto.borradorId as string, casoId } });
      if (!borrador) throw new NotFoundException("Borrador no encontrado");
      const flujo = await this.flujos.findOne({ where: { id: borrador.flujoId } });
      tipoEscrito = flujo?.tipoEscrito ?? null;
      flujoOrigen = flujo;
      sinEditar = borrador.contenidoEditado === null;
      texto = await this.textoAnonimoDelBorrador(casoId, borrador, dto.huella, usuario.id, auditarBloqueo);
      textoDelContexto = texto;
    }
    if (texto.length > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }

    // Contexto del revisor: área de derecho del catálogo, artículos del corpus y citas del texto (todo público).
    const caso = await this.casos.findOneOrFail({ where: { id: casoId }, relations: { areaDerecho: true } });
    const citasDelTexto: CitaDeclarada[] = extraerCitasDeTexto(texto)
      .map((c) => ({ norma: c.norma, articulo: c.articulo }))
      .slice(0, MAX_CITAS_DEL_TEXTO);
    const contexto: ContextoRevision = {
      tipo: "revision",
      origen: dto.documentoId ? "documento" : "borrador",
      tipoEscrito,
      tipoProceso: caso.areaDerecho?.nombre ?? null,
      texto: textoDelContexto,
      articulos: await recuperarArticulos(this.normas, "otro", [texto]),
      citasDelTexto,
      ...(sinEditar ? { seudonimosOrigen: flujoOrigen?.seudonimosEnviados ?? [] } : {}),
    };

    // Una revisión terminada no debe bloquear una nueva (después de la guardia y del tamaño).
    await this.cerrarPendientes(dto.borradorId ?? null, dto.documentoId ?? null);
    const origenClave = `ia_revision:${dto.borradorId ?? dto.documentoId}`;
    const revision = await this.dataSource.transaction(async (em) => {
      // Una revisión en curso por borrador y por documento: el candado evita que dos peticiones simultáneas se cuelen.
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [origenClave]);
      const enCurso = await em.exists(IaRevision, {
        where: dto.borradorId
          ? { borradorId: dto.borradorId, estado: "en_curso" }
          : { documentoId: dto.documentoId, estado: "en_curso" },
      });
      if (enCurso) throw demasiados("revision_en_curso", "Este texto ya se está revisando: espera a que termine");
      // Cuentan con el máximo de tareas activas por usuario de la Fase 5 (mismo candado que `IaService.crear`).
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_tareas:${usuario.id}`]);
      const activas = await em.count(IaTarea, {
        where: { creadoPorUsuarioId: usuario.id, conversacionId: IsNull(), estado: In(["en_cola", "procesando"]) },
      });
      const maximo = leerConfigIa(this.config).tareasPorUsuario;
      if (activas >= maximo) {
        throw demasiados(
          "demasiadas_tareas",
          `Ya tienes ${maximo} tareas de IA en curso: espera a que termine alguna`,
        );
      }
      const tarea = await em.save(
        em.create(IaTarea, {
          casoId,
          agente: "revisor_critico",
          documentoIds: dto.documentoId ? [dto.documentoId] : [],
          estado: "en_cola",
          promptVersion: etiquetaVersion("revisor_critico"),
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
        em.create(IaRevision, {
          casoId,
          borradorId: dto.borradorId ?? null,
          documentoId: dto.documentoId ?? null,
          tareaId: tarea.id,
          estado: "en_curso",
          errorCodigo: null,
          citas: [],
          creadoPor: usuario.id,
        }),
      );
    });
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId: usuario.id,
      casoId,
      agente: "revisor_critico",
      proveedor,
      promptVersion: etiquetaVersion("revisor_critico"),
      referenciaId: revision.id,
      resultado: "crear_revision",
    });
    this.logger.log(`Revisión ${revision.id} creada en el caso ${casoId}`);
    return this.aVista(revision);
  }

  /**
   * Texto ANÓNIMO de un borrador. Sin edición del abogado: el de la IA (ya anónimo). Con edición (`contenidoEditado`, texto
   * real): se anonimiza con el mapa del caso, pasa el escáner y el abogado debe haber confirmado ESTE texto anónimo
   * (409 `confirmar_anonimizacion` con la huella, o `texto_cambio`). El texto editado real nunca sale del servidor.
   */
  private async textoAnonimoDelBorrador(
    casoId: string,
    borrador: IaBorrador,
    huella: string | undefined,
    usuarioId: string,
    auditarBloqueo: (codigo: string) => Promise<void>,
  ): Promise<string> {
    const delCorpus = await this.normas.normas();
    const sinCitas = (t: string): string => sinCitasEnTexto(t, (c) => delCorpus.some((n) => coincide(n.nombre, c.norma)));
    const comprobarRiesgo = async (anonimo: string): Promise<void> => {
      const riesgos = await this.anonimizacion.riesgosDelTexto(casoId, sinCitas(anonimo));
      if (riesgos.length > 0) {
        await auditarBloqueo("bloqueo_anonimizacion");
        throw new UnprocessableEntityException({
          statusCode: 422,
          error: "Unprocessable Entity",
          message:
            "El texto aún parece contener datos personales o nombres que no están en los documentos del caso: descríbelos sin nombres propios",
          codigo: "riesgo_residual",
          campo: "borrador",
          riesgos,
        });
      }
    };
    if (borrador.contenidoEditado === null) {
      const c = borrador.contenidoAnonimo as Partial<ContenidoBorrador> | null;
      if (!c || typeof c.titulo !== "string" || !Array.isArray(c.secciones) || !Array.isArray(c.petitorio)) {
        throw new BadRequestException("El borrador no tiene un contenido que revisar");
      }
      const anonimo = textoDeBorrador(c as ContenidoBorrador);
      await comprobarRiesgo(anonimo);
      return anonimo;
    }
    const anonimo = await this.anonimizacion.anonimizarTextoLibre(casoId, borrador.contenidoEditado);
    await comprobarRiesgo(anonimo);
    if (anonimo !== borrador.contenidoEditado) {
      const esperada = this.anonimizacion.huellaDeTextoAnonimo(casoId, anonimo);
      if (!huella) {
        throw conflicto("confirmar_anonimizacion", "Revisa el texto anonimizado antes de enviarlo a la IA", {
          textoAnonimo: anonimo,
          riesgos: [],
          huella: esperada,
        });
      }
      if (!mismaHuella(esperada, huella)) {
        throw conflicto("texto_cambio", "El texto anonimizado cambió desde que lo revisaste: revísalo de nuevo");
      }
    }
    this.logger.log(`Revisión del borrador editado ${borrador.id} confirmada por el usuario ${usuarioId}`);
    return anonimo;
  }

  /* ------------------------------------------------------------------ */
  /* Consultas                                                          */
  /* ------------------------------------------------------------------ */

  async listarDeBorrador(casoId: string, borradorId: string, alcance: Alcance, usuarioId: string): Promise<RevisionResumen[]> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    if (!(await this.borradores.exists({ where: { id: borradorId, casoId } }))) {
      throw new NotFoundException("Borrador no encontrado");
    }
    await this.cerrarPendientes(borradorId, null);
    const filas = await this.revisiones.find({ where: { casoId, borradorId }, order: { createdAt: "DESC" }, take: MAX_LISTADO });
    await this.auditarListado(usuarioId, casoId, borradorId);
    return this.aResumenes(filas);
  }

  async listarDeDocumento(casoId: string, documentoId: string, alcance: Alcance, usuarioId: string): Promise<RevisionResumen[]> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    await this.documentos.asegurarDocumento(casoId, documentoId, alcance);
    await this.cerrarPendientes(null, documentoId);
    const filas = await this.revisiones.find({ where: { casoId, documentoId }, order: { createdAt: "DESC" }, take: MAX_LISTADO });
    await this.auditarListado(usuarioId, casoId, documentoId);
    return this.aResumenes(filas);
  }

  async obtener(casoId: string, id: string, alcance: Alcance, usuarioId: string): Promise<RevisionVista> {
    await asegurarCasoDeRedaccion(this.casos, casoId, alcance);
    const fila = await this.revisiones.findOne({ where: { id, casoId } });
    if (!fila) throw new NotFoundException("Revisión no encontrada");
    const actual = await this.sincronizar(fila);
    const vista = await this.aVista(actual);
    // Solo se audita cuando se entrega el resultado (con datos reales): los sondeos de una revisión en curso no cuentan.
    if (vista.resultado !== null) {
      await this.auditoria.registrar({
        tareaId: null,
        usuarioId,
        casoId,
        agente: "revisor_critico",
        proveedor: leerConfigIa(this.config).proveedor,
        referenciaId: actual.id,
        resultado: "ver_revision",
      });
    }
    return vista;
  }

  private async auditarListado(usuarioId: string, casoId: string, referenciaId: string): Promise<void> {
    await this.auditoria.registrar({
      tareaId: null,
      usuarioId,
      casoId,
      agente: "revisor_critico",
      proveedor: leerConfigIa(this.config).proveedor,
      referenciaId,
      resultado: "listar_revisiones",
    });
  }

  private async aResumenes(filas: IaRevision[]): Promise<RevisionResumen[]> {
    const ids = filas.map((f) => f.tareaId).filter((x): x is string => !!x);
    const tareas = ids.length > 0 ? await this.tareas.find({ where: { id: In(ids) }, select: { id: true, resultado: true } }) : [];
    const conteos = new Map(tareas.map((t) => [t.id, contarSeveridades(t.resultado)]));
    return filas.map((f) => ({
      id: f.id,
      estado: f.estado,
      origen: f.borradorId ? "borrador" : "documento",
      borradorId: f.borradorId,
      documentoId: f.documentoId,
      conteo: f.tareaId && f.estado === "completado" ? (conteos.get(f.tareaId) ?? null) : null,
      createdAt: f.createdAt,
    }));
  }

  /* ------------------------------------------------------------------ */
  /* Orquestación                                                       */
  /* ------------------------------------------------------------------ */

  /**
   * Cierra la revisión cuya tarea del revisor es `tareaId`, si esa tarea ya terminó: verifica las citas (las del texto
   * revisado y las del resultado) y la deja `completado` o `fallido`. Sin efecto si ya no está en curso.
   */
  async avanzar(tareaId: string): Promise<void> {
    const revision = await this.revisiones.findOne({ where: { tareaId, estado: "en_curso" } });
    if (!revision) return;
    const tarea = await this.tareas.findOne({ where: { id: tareaId } });
    if (!tarea) return;
    if (tarea.estado === "fallida") {
      await this.cerrarFallido(revision.id, tarea.errorCodigo ?? "error_proveedor");
      return;
    }
    if (tarea.estado !== "completada") return;
    if (!esSalidaRevisor(tarea.resultado) || !esContextoRevision(tarea.contexto)) {
      this.logger.warn(`Revisión ${revision.id} fallida: la tarea ${tarea.id} terminó sin un resultado válido`);
      await this.cerrarFallido(revision.id, "salida_invalida");
      return;
    }
    let citas: CitaVerificada[];
    try {
      citas = await verificarCitas(this.normas, tarea.contexto.citasDelTexto, textoDeRevision(tarea.resultado));
    } catch (error) {
      this.logger.warn(`Revisión ${revision.id} fallida: no se pudieron verificar las citas (${nombreDe(error)})`);
      await this.cerrarFallido(revision.id, "salida_invalida");
      return;
    }
    await this.revisiones.update({ id: revision.id, estado: "en_curso" }, { estado: "completado", citas, errorCodigo: null });
  }

  /** Si la tarea de una revisión en curso ya terminó, la cierra. Devuelve la fila actualizada. */
  private async sincronizar(r: IaRevision): Promise<IaRevision> {
    if (r.estado !== "en_curso" || !r.tareaId) return r;
    await this.avanzar(r.tareaId);
    return this.revisiones.findOneOrFail({ where: { id: r.id } });
  }

  private async cerrarPendientes(borradorId: string | null, documentoId: string | null): Promise<void> {
    const pendientes = await this.revisiones.find({
      where: borradorId ? { borradorId, estado: "en_curso" } : { documentoId: documentoId as string, estado: "en_curso" },
    });
    for (const p of pendientes) await this.sincronizar(p);
  }

  private async cerrarFallido(id: string, codigo: string): Promise<void> {
    await this.revisiones.update({ id, estado: "en_curso" }, { estado: "fallido", errorCodigo: codigo.slice(0, 40) });
    this.logger.warn(`Revisión ${id} fallida: ${codigo}`);
  }

  /**
   * Al arrancar y cada 30 s: cierra las revisiones cuya tarea ya terminó, las que perdieron su tarea y las que llevan
   * demasiado sin avanzar. Ninguna se queda `en_curso` para siempre.
   */
  async retomar(): Promise<void> {
    if (this.revisando) return;
    this.revisando = true;
    try {
      const terminadas: { id: string }[] = await this.dataSource.query(
        `SELECT t.id FROM ia_revisiones r JOIN ia_tareas t ON t.id = r.tarea_id
          WHERE r.estado = 'en_curso' AND t.estado IN ('completada', 'fallida')`,
      );
      for (const t of terminadas) {
        try {
          await this.avanzar(t.id);
        } catch {
          this.logger.warn(`No se pudo cerrar la revisión de la tarea ${t.id}`);
        }
      }
      await this.dataSource.query(
        `UPDATE ia_revisiones SET estado = 'fallido', error_codigo = 'tarea_perdida', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso'
            AND (tarea_id IS NULL OR NOT EXISTS (SELECT 1 FROM ia_tareas t WHERE t.id = ia_revisiones.tarea_id))`,
      );
      await this.dataSource.query(
        `UPDATE ia_revisiones SET estado = 'fallido', error_codigo = 'tiempo_agotado', updated_at = CURRENT_TIMESTAMP
          WHERE estado = 'en_curso' AND updated_at < LOCALTIMESTAMP - make_interval(secs => $1)`,
        [TOPE_REVISION_SIN_AVANCE_MS / 1000],
      );
    } catch {
      this.logger.warn("No se pudieron revisar las revisiones en curso; se reintenta en 30 s");
    } finally {
      this.revisando = false;
    }
  }

  /* ------------------------------------------------------------------ */

  /** Vista para el abogado: el resultado se rehidrata aquí, solo con los seudónimos enviados en la tarea. */
  private async aVista(r: IaRevision): Promise<RevisionVista> {
    const tarea = r.tareaId ? await this.tareas.findOne({ where: { id: r.tareaId } }) : null;
    const advertencias: string[] = [];
    let resultado: SalidaRevisor | null = null;
    if (r.estado === "completado" && tarea && tarea.estado === "completada" && esSalidaRevisor(tarea.resultado)) {
      const inverso = await this.anonimizacion.mapaInverso(r.casoId);
      const rh = rehidratar(tarea.resultado, inverso, new Set(tarea.seudonimosEnviados ?? []));
      resultado = rh.valor as SalidaRevisor;
      if (rh.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    if (r.citas.some((c) => c.estado !== "verificada")) advertencias.push(ADVERTENCIA_CITAS_REVISION);
    return {
      id: r.id,
      casoId: r.casoId,
      borradorId: r.borradorId,
      documentoId: r.documentoId,
      estado: r.estado,
      errorCodigo: r.errorCodigo,
      progreso: { etapa: r.estado === "en_curso" ? "revisando" : "terminado", tareaEstado: tarea?.estado ?? null },
      resultado,
      conteo: resultado ? contarSeveridades(resultado) : null,
      citas: r.citas,
      advertencias,
      createdAt: r.createdAt,
      updatedAt: r.updatedAt,
    };
  }
}
