import {
  BadRequestException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { In, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { Caso } from "../../entities/caso.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { DocumentosService } from "../documentos/documentos.service";
import { AGENTES, ConfigAgente, esAgente, etiquetaVersion, NombreAgente } from "./agentes";
import { CrearTareaDto, TareaIaVista } from "./dto/crear-tarea.dto";
import { GuardiaBloqueoError, GuardiaEnvioService } from "./guardia-envio.service";
import { leerConfigIa, MAX_CARACTERES_TAREA, MAX_TAREAS_ACTIVAS_USUARIO } from "./ia-config";
import { IaAuditoriaService } from "./ia-auditoria.service";
import { esEscenarioFalso } from "./proveedores/proveedor-falso";
import { rehidratar } from "./rehidratar";

/** Aviso (genérico, sin revelar el seudónimo) cuando el resultado trae seudónimos que no se enviaron. */
export const ADVERTENCIA_DATOS_AJENOS = "La IA mencionó datos que no estaban en el documento enviado";

/** Máximo de tareas que lista `GET /tareas`. */
const MAX_LISTADO = 50;

/** Cuerpo del 422 de la guardia: `codigo`, `documentoId` y, si es riesgo residual, `riesgos` (siempre un arreglo). */
export function excepcionDeGuardia(error: GuardiaBloqueoError): UnprocessableEntityException {
  return new UnprocessableEntityException({
    statusCode: 422,
    error: "Unprocessable Entity",
    message: error.message,
    codigo: error.codigo,
    documentoId: error.documentoId,
    ...(error.codigo === "riesgo_residual" ? { riesgos: error.riesgos ?? [] } : {}),
  });
}

@Injectable()
export class IaService {
  private readonly logger = new Logger(IaService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly documentos: DocumentosService,
    private readonly anonimizacion: AnonimizacionService,
    private readonly guardia: GuardiaEnvioService,
    private readonly auditoria: IaAuditoriaService,
    @InjectRepository(IaTarea)
    private readonly tareas: Repository<IaTarea>,
    @InjectRepository(Caso)
    private readonly casos: Repository<Caso>,
  ) {}

  /**
   * Escenario de prueba (`x-ia-escenario`): solo se acepta con `IA_PROVEEDOR=falso` y `NODE_ENV` explícito en
   * development/test, o con `IA_PERMITIR_ESCENARIOS=true`. Con `NODE_ENV` sin definir se ignora. En cualquier otro
   * caso se ignora sin avisar. Con valor inválido (donde sí se acepta) responde 400.
   */
  private escenarioPermitido(cabecera: string | string[] | undefined): string | null {
    const valor = Array.isArray(cabecera) ? cabecera[0] : cabecera;
    if (valor === undefined || valor === "") return null;
    const cfg = leerConfigIa(this.config);
    if (!cfg.escenariosPermitidos) return null;
    if (!esEscenarioFalso(valor)) {
      throw new BadRequestException("x-ia-escenario debe ser ok, fallo, lento, invalido o inventa");
    }
    return valor;
  }

  async crear(
    casoId: string,
    dto: CrearTareaDto,
    alcance: Alcance,
    usuarioId: string,
    cabeceraEscenario?: string | string[],
  ): Promise<TareaIaVista> {
    if (!esAgente(dto.agente)) throw new BadRequestException("El agente no existe");
    const agente: NombreAgente = dto.agente;
    if (dto.documentoIds.length > AGENTES[agente].maxDocumentos) {
      throw new BadRequestException(
        `El agente admite como máximo ${AGENTES[agente].maxDocumentos} documentos`,
      );
    }
    const escenario = this.escenarioPermitido(cabeceraEscenario);
    // 404 si el caso no es del abogado; luego, un agente restringido solo corre sobre el estado que exige.
    await this.documentos.asegurarCaso(casoId, alcance);
    const estadoRequerido = (AGENTES[agente] as ConfigAgente).soloEnEstado;
    if (estadoRequerido) {
      const caso = await this.casos.findOne({ where: { id: casoId }, select: { id: true, estado: true } });
      if (caso?.estado !== estadoRequerido) {
        throw new BadRequestException(`El agente ${agente} solo se puede usar sobre una admisión en curso`);
      }
    }
    // 404 si el caso o un documento no es del abogado (o no existe).
    for (const id of dto.documentoIds) {
      await this.documentos.asegurarDocumento(casoId, id, alcance);
    }
    // Guardia síncrona: responde 422 antes de crear nada. Se vuelve a ejecutar justo antes de llamar al proveedor.
    let caracteres = 0;
    for (const id of dto.documentoIds) {
      try {
        caracteres += (await this.guardia.verificar(casoId, id)).length;
      } catch (error) {
        if (error instanceof GuardiaBloqueoError) {
          await this.auditoria.registrar({
            tareaId: null,
            usuarioId,
            casoId,
            agente,
            proveedor: leerConfigIa(this.config).proveedor,
            promptVersion: etiquetaVersion(agente),
            resultado: error.codigo,
          });
          throw excepcionDeGuardia(error);
        }
        throw error;
      }
    }
    if (caracteres > MAX_CARACTERES_TAREA) {
      throw new PayloadTooLargeException({
        statusCode: 413,
        error: "Payload Too Large",
        message: `El texto a enviar supera el máximo de ${MAX_CARACTERES_TAREA.toLocaleString("es-BO")} caracteres por tarea`,
        codigo: "texto_demasiado_largo",
      });
    }
    // Máximo de tareas activas por usuario; el candado evita que dos peticiones simultáneas se cuelen.
    const tarea = await this.tareas.manager.transaction(async (em) => {
      await em.query("SELECT pg_advisory_xact_lock(hashtext($1))", [`ia_tareas:${usuarioId}`]);
      const activas = await em.count(IaTarea, {
        where: { creadoPorUsuarioId: usuarioId, estado: In(["en_cola", "procesando"]) },
      });
      if (activas >= MAX_TAREAS_ACTIVAS_USUARIO) {
        throw new HttpException(
          {
            statusCode: 429,
            error: "Too Many Requests",
            message: `Ya tienes ${MAX_TAREAS_ACTIVAS_USUARIO} tareas de IA en curso: espera a que termine alguna`,
            codigo: "demasiadas_tareas",
          },
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      return em.save(
      em.create(IaTarea, {
        casoId,
        agente,
        documentoIds: dto.documentoIds,
        estado: "en_cola",
        promptVersion: etiquetaVersion(agente),
        resultado: null,
        errorCodigo: null,
        intentos: 0,
        escenario,
        seudonimosEnviados: [],
        creadoPorUsuarioId: usuarioId,
      }),
      );
    });
    this.logger.log(`Tarea de IA ${tarea.id} (${agente}) en cola para el caso ${casoId}`);
    return this.aVista(tarea, null);
  }

  async listar(casoId: string, alcance: Alcance, usuarioId: string): Promise<TareaIaVista[]> {
    await this.documentos.asegurarCaso(casoId, alcance);
    const filas = await this.tareas.find({
      where: { casoId },
      order: { createdAt: "DESC" },
      take: MAX_LISTADO,
    });
    const inverso = await this.inversoSiHaceFalta(casoId, filas);
    await this.auditarVista(filas, usuarioId);
    return filas.map((t) => this.aVista(t, inverso));
  }

  async obtener(casoId: string, id: string, alcance: Alcance, usuarioId: string): Promise<TareaIaVista> {
    await this.documentos.asegurarCaso(casoId, alcance);
    const tarea = await this.tareas.findOne({ where: { id, casoId } });
    if (!tarea) throw new NotFoundException("Tarea no encontrada");
    await this.auditarVista([tarea], usuarioId);
    return this.aVista(tarea, await this.inversoSiHaceFalta(casoId, [tarea]));
  }

  /** `ver_resultado_ia`: una vez por tarea completada y usuario, sin contenido. */
  private async auditarVista(filas: IaTarea[], usuarioId: string): Promise<void> {
    const proveedor = leerConfigIa(this.config).proveedor;
    for (const t of filas) {
      if (t.estado !== "completada" || t.resultado == null) continue;
      await this.auditoria.registrarVistaResultado({
        tareaId: t.id,
        usuarioId,
        casoId: t.casoId,
        agente: t.agente,
        proveedor,
        promptVersion: t.promptVersion,
      });
    }
  }

  private async inversoSiHaceFalta(
    casoId: string,
    filas: IaTarea[],
  ): Promise<Map<string, string> | null> {
    if (!filas.some((t) => t.estado === "completada" && t.resultado != null)) return null;
    return this.anonimizacion.mapaInverso(casoId);
  }

  /** El resultado se rehidrata aquí, en el servidor, solo al responder al dueño del caso o al admin. */
  private aVista(t: IaTarea, inverso: Map<string, string> | null): TareaIaVista {
    let resultado: unknown = null;
    const advertencias: string[] = [];
    if (t.resultado != null && inverso) {
      // Solo se rehidratan los seudónimos que se enviaron en esta tarea; los demás quedan como [X_n] y se avisa.
      const r = rehidratar(t.resultado, inverso, new Set(t.seudonimosEnviados ?? []));
      // La propuesta de admisión (datos reales de las partes) solo sale por `GET /admisiones/:id/propuesta`.
      if (t.agente !== "admision") resultado = r.valor;
      if (r.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    }
    return {
      id: t.id,
      casoId: t.casoId,
      agente: t.agente,
      documentoIds: t.documentoIds,
      estado: t.estado,
      promptVersion: t.promptVersion,
      resultado,
      errorCodigo: t.errorCodigo,
      advertencias,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    };
  }
}
