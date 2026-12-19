import { randomBytes } from "node:crypto";
import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectRepository } from "@nestjs/typeorm";
import { DataSource, EntityManager, Repository } from "typeorm";
import { Alcance } from "../../common/utils/alcance";
import { ESTADO_ADMISION } from "../../common/utils/admision";
import { asegurarAbogadoActivo } from "../../common/utils/asegurar-abogado-activo";
import { borrarArchivosDeCasos } from "../../common/utils/almacenamiento-documentos";
import {
  asegurarMismoResponsable,
  asignarSiSinResponsable,
} from "../../common/utils/cliente-responsable";
import { Abogado } from "../../entities/abogado.entity";
import { AreaDerecho } from "../../entities/area-derecho.entity";
import { Caso } from "../../entities/caso.entity";
import { CasoActuacion } from "../../entities/caso-actuacion.entity";
import { Cliente } from "../../entities/cliente.entity";
import { Oficina } from "../../entities/oficina.entity";
import { TipoCita } from "../../entities/tipo-cita.entity";
import { IaAuditoria } from "../../entities/ia-auditoria.entity";
import { IaTarea } from "../../entities/ia-tarea.entity";
import { TipoCaso } from "../../entities/tipo-caso.entity";
import { AnonimizacionService } from "../anonimizacion/anonimizacion.service";
import { CasosService } from "../casos/casos.service";
import { getFechaHoraBolivia } from "../citas/citas.constants";
import { CitasService } from "../citas/citas.service";
import { CreateCitaDto } from "../citas/dto/cita.dto";
import { DocumentosService } from "../documentos/documentos.service";
import { cargarPrompt, numeroDeVersion } from "../ia/agentes";
import { leerConfigIa } from "../ia/ia-config";
import { ADVERTENCIA_DATOS_AJENOS } from "../ia/ia.service";
import { rehidratar, seudonimosEn } from "../ia/rehidratar";
import { validarEsquema } from "../ia/validador-esquema";
import {
  AdmisionCreada,
  AdmisionDetalle,
  AdmisionListada,
  ClienteConfirmarDto,
  ConfirmarAdmisionDto,
  ConfirmarTodoDto,
  ConfirmarTodoRespuesta,
  CrearAdmisionDto,
  EstadoAnonimizacionAdmision,
  ParteReal,
  PropuestaAdmision,
  PropuestaCita,
  TareaAdmisionResumen,
} from "./dto/admision.dto";
import { parsearFechaMencionada, sugerirFechaCita } from "./cita-sugerida";
import { ClienteCandidato, buscarDuplicados, normalizarCi, normalizarCorreo, normalizarTelefono, palabrasDeNombre } from "./duplicados";
import { sugerirCatalogos } from "./sugerir-catalogos";

/** Aviso cuando algún dato de la propuesta no pudo recuperarse del documento original. */
export const ADVERTENCIA_DATOS_SIN_RECUPERAR =
  "Algunos datos de la propuesta no se pudieron recuperar del documento: complétalos a mano";

const TITULO_PROVISIONAL = "Admisión en curso";

const ETIQUETA_PROCESO: Record<string, string> = {
  divorcio: "Divorcio",
  asistencia_familiar: "Asistencia familiar",
  guarda: "Guarda",
  filiacion: "Filiación",
  violencia: "Violencia",
  otro: "Asunto de familia",
};

/** Máximo de candidatos que se traen de la base para buscar duplicados. */
const MAX_CANDIDATOS_DUPLICADOS = 500;
/** Nombre del cliente en minúsculas y sin tildes (como `palabrasDeNombre`). */
const SQL_NOMBRE_NORMALIZADO =
  "translate(lower(c.nombre_completo), 'áàäâéèëêíìïîóòöôúùüûñ', 'aaaaeeeeiiiioooouuuun')";

const ROL_DEL_CLIENTE = /demandante|solicitante|cliente|actor|denunciante/i;

/** Forma de la salida del agente (ya validada contra `prompts/admision.schema.json` al guardarla). */
interface ResultadoAdmision {
  tipoProceso: string;
  partes: ParteReal[];
  hechos: string[];
  pretension: string;
  fechasClave: { fecha: string; descripcion: string }[];
  hijos: { cantidad: number | null; edades: string[] };
  bienes: string[];
  urgencia: "baja" | "media" | "alta";
  juzgado: string | null;
  nurej: string | null;
  camposFaltantes: string[];
  /** Solo en la versión 2 del prompt de admisión; null o ausente si no hay motivo para agendar. */
  cita?: { motivo: string; urgencia: "baja" | "media" | "alta"; fechaMencionada: string | null } | null;
  confianza: { tipoProceso: number; partes: number; hechos: number };
}

const normalizarNombre = (nombre: string): string => palabrasDeNombre(nombre).join(" ");

const etiquetaProceso = (tipo: string): string => ETIQUETA_PROCESO[tipo] ?? ETIQUETA_PROCESO.otro;

const recortar = (texto: string, max: number): string => (texto.length > max ? texto.slice(0, max) : texto);

function resumirEstado(estados: readonly string[]): EstadoAnonimizacionAdmision {
  if (estados.length === 0) return "sin_documentos";
  if (estados.every((e) => e === "revisado")) return "revisado";
  if (estados.every((e) => e === "sin_anonimizar")) return "sin_anonimizar";
  return "borrador";
}

function resumenTarea(t: IaTarea): TareaAdmisionResumen {
  return {
    id: t.id,
    estado: t.estado as TareaAdmisionResumen["estado"],
    errorCodigo: t.errorCodigo,
    promptVersion: t.promptVersion,
    documentoIds: t.documentoIds,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

/**
 * Admisión: un caso en estado `admision` (sin cliente) sobre el que se suben documentos, se anonimizan y se lanza el
 * agente `admision`. Nada se crea sin la confirmación del abogado: `confirmar` completa el caso en una transacción.
 * Un caso en admisión solo existe aquí: el resto de la API de casos lo trata como inexistente.
 */
@Injectable()
export class AdmisionesService {
  private readonly logger = new Logger(AdmisionesService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly documentos: DocumentosService,
    private readonly anonimizacion: AnonimizacionService,
    private readonly casosService: CasosService,
    private readonly citasService: CitasService,
    @InjectRepository(Caso) private readonly casos: Repository<Caso>,
    @InjectRepository(Cliente) private readonly clientes: Repository<Cliente>,
    @InjectRepository(Abogado) private readonly abogados: Repository<Abogado>,
    @InjectRepository(IaTarea) private readonly tareas: Repository<IaTarea>,
    @InjectRepository(IaAuditoria) private readonly auditoria: Repository<IaAuditoria>,
    @InjectRepository(AreaDerecho) private readonly areas: Repository<AreaDerecho>,
    @InjectRepository(TipoCaso) private readonly tiposCaso: Repository<TipoCaso>,
  ) {}

  /** Una admisión ajena (o un caso que no es admisión) responde 404 para no revelar que existe. */
  private async buscar(id: string, alcance: Alcance, manager?: EntityManager): Promise<Caso> {
    const repo = manager ? manager.getRepository(Caso) : this.casos;
    const caso = await repo.findOne({
      where: alcance
        ? { id, estado: ESTADO_ADMISION, abogadoId: alcance }
        : { id, estado: ESTADO_ADMISION },
    });
    if (!caso) throw new NotFoundException("Admisión no encontrada");
    return caso;
  }

  async crear(dto: CrearAdmisionDto, alcance: Alcance, usuarioId: string): Promise<AdmisionCreada> {
    const abogadoId = alcance ?? dto.abogadoId;
    if (!abogadoId) throw new BadRequestException("El abogado es requerido");
    await asegurarAbogadoActivo(this.abogados, abogadoId);
    const caso = await this.casos.save(
      this.casos.create({
        codigoCaso: `ADM-${randomBytes(4).toString("hex")}`,
        titulo: TITULO_PROVISIONAL,
        descripcion: null,
        clienteId: null,
        abogadoId,
        estado: ESTADO_ADMISION,
        fechaInicio: getFechaHoraBolivia().hoyStr,
        creadoPorUsuarioId: usuarioId,
      }),
    );
    return { id: caso.id, codigoProvisional: caso.codigoCaso, createdAt: caso.createdAt };
  }

  async listar(alcance: Alcance): Promise<AdmisionListada[]> {
    const filas = await this.casos.find({
      where: alcance ? { estado: ESTADO_ADMISION, abogadoId: alcance } : { estado: ESTADO_ADMISION },
      order: { createdAt: "DESC" },
    });
    if (filas.length === 0) return [];
    const ids = filas.map((c) => c.id);
    const docs: { casoId: string; estado: string }[] = await this.dataSource.query(
      `SELECT d.caso_id AS "casoId", COALESCE(a.estado, 'sin_anonimizar') AS estado
         FROM caso_documentos d LEFT JOIN anonimizaciones a ON a.documento_id = d.id
        WHERE d.caso_id = ANY($1::uuid[])`,
      [ids],
    );
    const tareas: { id: string; casoId: string; estado: TareaAdmisionResumen["estado"]; errorCodigo: string | null }[] =
      await this.dataSource.query(
        `SELECT DISTINCT ON (caso_id) id, caso_id AS "casoId", estado, error_codigo AS "errorCodigo"
           FROM ia_tareas WHERE agente = 'admision' AND caso_id = ANY($1::uuid[])
          ORDER BY caso_id, created_at DESC`,
        [ids],
      );
    return filas.map((c) => {
      const estados = docs.filter((d) => d.casoId === c.id).map((d) => d.estado);
      const t = tareas.find((x) => x.casoId === c.id);
      return {
        id: c.id,
        codigoProvisional: c.codigoCaso,
        abogadoId: c.abogadoId,
        createdAt: c.createdAt,
        numeroDocumentos: estados.length,
        estadoAnonimizacion: resumirEstado(estados),
        ultimaTarea: t ? { id: t.id, estado: t.estado, errorCodigo: t.errorCodigo } : null,
      };
    });
  }

  async detalle(id: string, alcance: Alcance): Promise<AdmisionDetalle> {
    const caso = await this.buscar(id, alcance);
    const documentos = await this.documentos.listar(caso.id, alcance);
    const ultima = await this.tareas.findOne({
      where: { casoId: caso.id, agente: "admision" },
      order: { createdAt: "DESC" },
    });
    return {
      id: caso.id,
      codigoProvisional: caso.codigoCaso,
      abogadoId: caso.abogadoId,
      createdAt: caso.createdAt,
      documentos,
      estadoAnonimizacion: resumirEstado(documentos.map((d) => d.estadoAnonimizacion)),
      ultimaTarea: ultima ? resumenTarea(ultima) : null,
    };
  }

  /**
   * La propuesta a partir de la última tarea `admision` completada, rehidratada solo aquí, en el servidor, con los
   * seudónimos que se enviaron a la IA (el resto queda como `[X_n]` y genera una advertencia).
   */
  async propuesta(
    id: string,
    parte: number | undefined,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<PropuestaAdmision> {
    const caso = await this.buscar(id, alcance);
    const tarea = await this.tareas.findOne({
      where: { casoId: caso.id, agente: "admision", estado: "completada" },
      order: { createdAt: "DESC" },
    });
    if (!tarea || tarea.resultado == null) {
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        message: "Todavía no hay una propuesta: analiza los documentos con IA primero",
        codigo: "sin_propuesta",
      });
    }
    // Lo guardado se vuelve a comprobar contra el esquema de la versión con que se generó.
    let invalida = false;
    try {
      const version = numeroDeVersion(tarea.promptVersion);
      if (version === null) throw new Error("versión inválida");
      invalida = validarEsquema(tarea.resultado, cargarPrompt("admision", version).esquema).length > 0;
    } catch {
      invalida = true;
    }
    if (invalida) {
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        message: "La propuesta guardada no es válida: vuelve a analizar los documentos",
        codigo: "propuesta_invalida",
      });
    }

    const inverso = await this.anonimizacion.mapaInverso(caso.id);
    const r = rehidratar(tarea.resultado, inverso, new Set(tarea.seudonimosEnviados ?? []));
    const real = r.valor as ResultadoAdmision;
    const advertencias: string[] = [];
    if (r.inventados) advertencias.push(ADVERTENCIA_DATOS_AJENOS);
    if (seudonimosEn(JSON.stringify(real)).length > 0) advertencias.push(ADVERTENCIA_DATOS_SIN_RECUPERAR);

    if (parte !== undefined && parte >= real.partes.length) {
      throw new BadRequestException("La parte indicada no existe");
    }
    let parteCliente: number | null = null;
    if (real.partes.length > 0) {
      if (parte !== undefined) {
        parteCliente = parte;
      } else {
        const i = real.partes.findIndex((p) => ROL_DEL_CLIENTE.test(p.rol));
        parteCliente = i >= 0 ? i : 0;
      }
    }
    const elegida = parteCliente === null ? null : real.partes[parteCliente];
    const cliente = {
      nombreCompleto: recortar(elegida?.nombre ?? "", 255),
      telefono: elegida?.telefono ? recortar(elegida.telefono, 20) : null,
      email: elegida?.correo ? recortar(elegida.correo, 255) : null,
    };

    // Solo los clientes del abogado de la admisión (también para el admin), prefiltrados en SQL.
    const existentes = await this.candidatosDuplicados(cliente, caso.abogadoId);
    const duplicados = buscarDuplicados(cliente, existentes);
    const sugeridos = await sugerirCatalogos(real.tipoProceso, this.areas, this.tiposCaso);

    await this.auditoria.insert({
      tareaId: tarea.id,
      usuarioId,
      casoId: caso.id,
      agente: "admision",
      proveedor: leerConfigIa(this.config).proveedor,
      promptVersion: tarea.promptVersion,
      resultado: "ver_propuesta_admision",
    });

    const etiqueta = etiquetaProceso(real.tipoProceso);
    const cita = await this.citaSugerida(real, caso.abogadoId, sugeridos, etiqueta);
    return {
      partes: real.partes.map((p) => ({ ...p, esClienteProbable: ROL_DEL_CLIENTE.test(p.rol) })),
      parteCliente,
      cliente,
      caso: {
        titulo: recortar(cliente.nombreCompleto ? `${etiqueta} - ${cliente.nombreCompleto}` : etiqueta, 255),
        descripcion: real.pretension,
        tipoProceso: real.tipoProceso,
        areaDerechoId: sugeridos.areaDerechoId,
        tipoCasoId: sugeridos.tipoCasoId,
        juzgado: real.juzgado ? recortar(real.juzgado, 255) : null,
        nurej: real.nurej ? recortar(real.nurej, 100) : null,
        prioridad: real.urgencia,
      },
      hechos: real.hechos,
      fechasClave: real.fechasClave,
      hijos: real.hijos,
      bienes: real.bienes,
      camposFaltantes: real.camposFaltantes,
      confianza: real.confianza,
      advertencias,
      duplicados,
      cita,
    };
  }

  /**
   * Cita de primera atención sugerida: el motivo y la urgencia vienen de la propuesta (o, si el prompt no los dio, del
   * tipo de proceso); la fecha, la mencionada en los documentos si es futura, hábil y libre; si no, el próximo día hábil
   * a las 09:00 sin choque con otra cita del abogado. Solo es una sugerencia: nada se crea aquí.
   */
  private async citaSugerida(
    real: ResultadoAdmision,
    abogadoId: string,
    sugeridos: { areaDerechoId: string | null; tipoCasoId: string | null },
    etiqueta: string,
  ): Promise<PropuestaCita> {
    const { hoyStr } = getFechaHoraBolivia();
    const filas: { fecha: string; hora: string }[] = await this.dataSource.query(
      `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora FROM citas
        WHERE abogado_id = $1 AND estado IN ('pendiente', 'confirmada') AND fecha > $2::date AND fecha <= $2::date + 61`,
      [abogadoId, hoyStr],
    );
    const ocupadas = new Set(filas.map((f) => `${f.fecha}|${f.hora}`));
    const { fecha, hora } = sugerirFechaCita(hoyStr, parsearFechaMencionada(real.cita?.fechaMencionada), ocupadas);
    return {
      descripcion: recortar(real.cita?.motivo?.trim() || `Primera atención: ${etiqueta}`, 500),
      urgencia: real.cita?.urgencia ?? real.urgencia,
      fechaSugerida: fecha,
      horaSugerida: hora,
      tipoCitaId: await this.tipoCitaInicial(),
      areaDerechoId: sugeridos.areaDerechoId,
      tipoCasoId: sugeridos.tipoCasoId,
    };
  }

  /** «Consulta inicial» si existe; si no, cualquier tipo de cita activo; si no hay ninguno, null. */
  private async tipoCitaInicial(): Promise<string | null> {
    const filas: { id: string }[] = await this.dataSource.query(
      `SELECT id FROM tipos_cita WHERE activo = TRUE
        ORDER BY (lower(nombre) LIKE 'consulta inicial%') DESC, nombre LIMIT 1`,
    );
    return filas[0]?.id ?? null;
  }

  /** Convierte la admisión en un caso normal, en una transacción. Devuelve el caso como `GET /casos/:id`. */
  async confirmar(id: string, dto: ConfirmarAdmisionDto, alcance: Alcance, usuarioId: string): Promise<Caso> {
    this.validarClienteConfirmar(dto.cliente);
    await this.dataSource.transaction((em) => this.confirmarEnTransaccion(em, id, dto, alcance, usuarioId));
    this.logger.log(`Admisión ${id} confirmada por el usuario ${usuarioId}`);
    return this.casosService.findOne(id, alcance);
  }

  /**
   * Admisión ampliada (Fase 9): en UNA transacción confirma la admisión (cliente principal y caso, igual que
   * `confirmar`), crea los clientes adicionales y, si se pide, la cita de primera atención ligada al caso. Si algo
   * falla (por ejemplo un choque de horario, 409 `cita_no_disponible`) no se crea nada.
   */
  async confirmarTodo(
    id: string,
    dto: ConfirmarTodoDto,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<ConfirmarTodoRespuesta> {
    this.validarClienteConfirmar(dto.cliente);
    for (const c of dto.clientesAdicionales ?? []) this.validarClienteConfirmar(c);
    const resultado = await this.dataSource.transaction(async (em) => {
      const { caso, cliente } = await this.confirmarEnTransaccion(em, id, dto, alcance, usuarioId);
      const clientes: ConfirmarTodoRespuesta["clientes"] = [{ ...cliente, principal: true }];
      const vistos = new Set<string>([cliente.id]);
      const nombres = new Set<string>([normalizarNombre(cliente.nombreCompleto)]);
      for (const adicional of dto.clientesAdicionales ?? []) {
        const resuelto = await this.resolverCliente(em, adicional, alcance, caso.abogadoId);
        if (vistos.has(resuelto.id) || nombres.has(normalizarNombre(resuelto.nombreCompleto))) {
          throw new BadRequestException("Un cliente adicional está repetido o es igual al cliente principal");
        }
        vistos.add(resuelto.id);
        nombres.add(normalizarNombre(resuelto.nombreCompleto));
        clientes.push({ ...resuelto, principal: false });
      }
      let cita: ConfirmarTodoRespuesta["cita"] = null;
      if (dto.cita) cita = await this.crearCitaDeAdmision(em, dto, caso, cliente.id, alcance, usuarioId);
      await em.getRepository(IaAuditoria).insert({
        tareaId: null,
        usuarioId,
        casoId: caso.id,
        agente: "admision",
        proveedor: leerConfigIa(this.config).proveedor,
        referenciaId: cita?.id ?? null,
        resultado: "confirmar_todo",
      });
      return { clientes, cita };
    });
    this.logger.log(`Admisión ${id} confirmada (con cita: ${resultado.cita ? "sí" : "no"}) por el usuario ${usuarioId}`);
    return { caso: await this.casosService.findOne(id, alcance), ...resultado };
  }

  private validarClienteConfirmar(cliente: ClienteConfirmarDto): void {
    if ((cliente.id === undefined) === (cliente.nuevo === undefined)) {
      throw new BadRequestException("Indica el cliente: un cliente existente (id) o uno nuevo (nuevo), no ambos");
    }
  }

  /** Cliente existente del abogado (404 si es ajeno) o uno nuevo, dentro de la transacción `em`. */
  private async resolverCliente(
    em: EntityManager,
    dto: ClienteConfirmarDto,
    alcance: Alcance,
    abogadoDelCaso: string,
  ): Promise<{ id: string; nombreCompleto: string; nuevo: boolean }> {
    if (dto.id !== undefined) {
      // Un cliente ajeno (de otro abogado) responde 404 para el abogado; el admin solo puede vincular uno del
      // mismo abogado de la admisión.
      const cliente = await em.getRepository(Cliente).findOne({
        where: alcance ? { id: dto.id, abogadoId: alcance } : { id: dto.id },
      });
      if (!cliente) throw new NotFoundException("Cliente no encontrado");
      asegurarMismoResponsable(cliente, abogadoDelCaso);
      await asignarSiSinResponsable(em.getRepository(Cliente), cliente.id, abogadoDelCaso);
      return { id: cliente.id, nombreCompleto: cliente.nombreCompleto, nuevo: false };
    }
    if (dto.nuevo) {
      const creado = await em.getRepository(Cliente).save(
        em.getRepository(Cliente).create({
          nombreCompleto: dto.nuevo.nombreCompleto.trim(),
          telefono: dto.nuevo.telefono?.trim() || undefined,
          email: dto.nuevo.email?.trim() || undefined,
          abogadoId: abogadoDelCaso,
        }),
      );
      return { id: creado.id, nombreCompleto: creado.nombreCompleto, nuevo: true };
    }
    throw new BadRequestException("Indica el cliente");
  }

  /**
   * Núcleo de `confirmar` (lo comparte `confirmarTodo`): bloquea la admisión, valida el catálogo, resuelve el cliente
   * principal, completa el caso y deja la actuación y la auditoría.
   */
  private async confirmarEnTransaccion(
    em: EntityManager,
    id: string,
    dto: { cliente: ClienteConfirmarDto; caso: ConfirmarAdmisionDto["caso"] },
    alcance: Alcance,
    usuarioId: string,
  ): Promise<{ caso: Caso; cliente: { id: string; nombreCompleto: string; nuevo: boolean } }> {
    const proveedor = leerConfigIa(this.config).proveedor;
    // Se bloquea la fila: dos confirmaciones simultáneas no pueden crear dos casos (la segunda ve un 404).
    const caso = await em.getRepository(Caso).findOne({
      where: alcance
        ? { id, estado: ESTADO_ADMISION, abogadoId: alcance }
        : { id, estado: ESTADO_ADMISION },
      lock: { mode: "pessimistic_write" },
    });
    if (!caso) throw new NotFoundException("Admisión no encontrada");
    await asegurarAbogadoActivo(em.getRepository(Abogado), caso.abogadoId);

    if (dto.caso.areaDerechoId && !(await em.exists(AreaDerecho, { where: { id: dto.caso.areaDerechoId } }))) {
      throw new BadRequestException("El área de derecho no existe");
    }
    if (dto.caso.tipoCasoId) {
      const tipo = await em.getRepository(TipoCaso).findOne({ where: { id: dto.caso.tipoCasoId } });
      if (!tipo) throw new BadRequestException("El tipo de caso no existe");
      if (!tipo.activo) throw new BadRequestException("El tipo de caso no está activo");
      if (dto.caso.areaDerechoId && tipo.areaDerechoId !== dto.caso.areaDerechoId) {
        throw new BadRequestException("El tipo de caso no pertenece al área de derecho elegida");
      }
    }

    const cliente = await this.resolverCliente(em, dto.cliente, alcance, caso.abogadoId);

    const codigo = await this.casosService.asignarCodigoDefinitivo(em, caso.id, {
      titulo: dto.caso.titulo.trim(),
      descripcion: dto.caso.descripcion?.trim() || null,
      clienteId: cliente.id,
      areaDerechoId: dto.caso.areaDerechoId ?? null,
      tipoCasoId: dto.caso.tipoCasoId ?? null,
      // Mismo estado y valores iniciales que `CasosService.create`.
      estado: "en_evaluacion",
      etapaProcesal: "inicio",
      prioridad: dto.caso.prioridad ?? "media",
      nurej: dto.caso.nurej?.trim() || null,
      juzgado: dto.caso.juzgado?.trim() || null,
      fechaInicio: getFechaHoraBolivia().hoyStr,
    });

    // Sin datos personales en la descripción: solo el código del caso.
    await em.getRepository(CasoActuacion).save(
      em.getRepository(CasoActuacion).create({
        casoId: caso.id,
        tipo: "creacion",
        titulo: "Caso creado desde admisión",
        descripcion: `Caso ${codigo} creado desde una admisión confirmada por el abogado.`,
        usuarioId,
      }),
    );
    await em.getRepository(IaAuditoria).insert({
      tareaId: null,
      usuarioId,
      casoId: caso.id,
      agente: "admision",
      proveedor,
      resultado: "confirmar_admision",
    });
    return { caso, cliente };
  }

  /**
   * Cita de primera atención del cliente principal, ligada al caso, con las reglas de `CitasService` (día hábil, no
   * pasada, 60 días) y sin choque de horario del abogado. El tipo de cita y la oficina, si no vienen, se toman por
   * defecto («Consulta inicial» y la oficina del abogado).
   */
  private async crearCitaDeAdmision(
    em: EntityManager,
    dto: ConfirmarTodoDto,
    caso: Caso,
    clienteId: string,
    alcance: Alcance,
    usuarioId: string,
  ): Promise<{ id: string; fecha: string; hora: string }> {
    const cita = dto.cita;
    if (!cita) throw new BadRequestException("Faltan los datos de la cita");
    const areaDerechoId = dto.caso.areaDerechoId;
    const tipoCasoId = dto.caso.tipoCasoId;
    if (!areaDerechoId || !tipoCasoId) {
      throw new BadRequestException("Para agendar la cita indica el área de derecho y el tipo de caso");
    }
    if (cita.tipoCitaId && !(await em.exists(TipoCita, { where: { id: cita.tipoCitaId, activo: true } }))) {
      throw new BadRequestException("El tipo de cita no existe o no está activo");
    }
    if (cita.oficinaId && !(await em.exists(Oficina, { where: { id: cita.oficinaId, activo: true } }))) {
      throw new BadRequestException("La oficina no existe o no está activa");
    }
    const tipoCitaId = cita.tipoCitaId ?? (await this.tipoCitaInicial());
    const oficinaId = cita.oficinaId ?? (await this.oficinaPorDefecto(em, caso.abogadoId));
    if (!tipoCitaId || !oficinaId) {
      throw new BadRequestException("No hay un tipo de cita o una oficina activos para agendar la cita");
    }
    const datos: CreateCitaDto = {
      clienteId,
      abogadoId: caso.abogadoId,
      areaDerechoId,
      tipoCasoId,
      tipoCitaId,
      oficinaId,
      fecha: cita.fecha,
      hora: cita.hora,
      descripcion: cita.descripcion?.trim() || undefined,
      urgencia: cita.urgencia ?? dto.caso.prioridad ?? "media",
      origen: "panel_web",
      creadoPorUsuarioId: usuarioId,
    };
    try {
      const idCita = await this.citasService.crearEnTransaccion(em, datos, caso.abogadoId, alcance, caso.id);
      return { id: idCita, fecha: cita.fecha, hora: cita.hora };
    } catch (error) {
      if (error instanceof ConflictException) {
        throw new ConflictException({
          statusCode: 409,
          error: "Conflict",
          message: error.message,
          codigo: "cita_no_disponible",
        });
      }
      throw error;
    }
  }

  /** La oficina del abogado si está activa; si no, la primera activa. */
  private async oficinaPorDefecto(em: EntityManager, abogadoId: string): Promise<string | null> {
    const filas: { id: string }[] = await em.query(
      `SELECT o.id FROM oficinas o LEFT JOIN abogados a ON a.oficina_id = o.id AND a.id = $1
        WHERE o.activo = TRUE ORDER BY (a.id IS NOT NULL) DESC, o.nombre LIMIT 1`,
      [abogadoId],
    );
    return filas[0]?.id ?? null;
  }

  /** Descarta la admisión: borra el caso (con sus documentos, mapa y tareas por cascada) y los archivos. */
  async descartar(id: string, alcance: Alcance): Promise<{ message: string }> {
    // Borrado condicional y atómico: si `confirmar` ganó la carrera, la fila ya no es una admisión y no se toca.
    const borradas: unknown[] = await this.casos
      .createQueryBuilder()
      .delete()
      .from(Caso)
      .where(
        alcance ? "id = :id AND estado = :estado AND abogado_id = :alcance" : "id = :id AND estado = :estado",
        alcance ? { id, estado: ESTADO_ADMISION, alcance } : { id, estado: ESTADO_ADMISION },
      )
      .returning("id")
      .execute()
      .then((r) => (Array.isArray(r.raw) ? (r.raw as unknown[]) : []));
    if (borradas.length === 0) throw new NotFoundException("Admisión no encontrada");
    await borrarArchivosDeCasos([id]);
    return { message: "Admisión descartada" };
  }

  /**
   * Clientes del abogado que podrían coincidir (teléfono, correo o alguna palabra del nombre), filtrados en SQL para
   * no cargar toda la tabla. La decisión final la toma `buscarDuplicados`. Para el nombre solo cuentan las palabras de
   * 3 letras o más (una coincidencia real comparte al menos dos palabras del nombre).
   */
  private async candidatosDuplicados(
    cliente: { nombreCompleto: string; telefono: string | null; email: string | null; ci?: string | null },
    abogadoId: string,
  ): Promise<ClienteCandidato[]> {
    const condiciones: string[] = [];
    const parametros: Record<string, string> = { abogadoId };
    // El agente de admisión aún no extrae la CI; si la propuesta la trae, un cliente con la misma CI es el duplicado más claro.
    const ci = normalizarCi(cliente.ci);
    if (ci) {
      condiciones.push("lower(regexp_replace(COALESCE(c.ci, ''), '[^0-9a-zA-Z]', '', 'g')) = :ci");
      parametros.ci = ci;
    }
    const telefono = normalizarTelefono(cliente.telefono);
    if (telefono) {
      condiciones.push("right(regexp_replace(COALESCE(c.telefono, ''), '\\D', '', 'g'), 8) = :telefono");
      parametros.telefono = telefono;
    }
    const correo = normalizarCorreo(cliente.email);
    if (correo) {
      condiciones.push("lower(btrim(COALESCE(c.email, ''))) = :correo");
      parametros.correo = correo;
    }
    const palabras = [...new Set(palabrasDeNombre(cliente.nombreCompleto).filter((p) => p.length >= 3))].slice(0, 8);
    palabras.forEach((p, i) => {
      condiciones.push(`strpos(${SQL_NOMBRE_NORMALIZADO}, :p${i}) > 0`);
      parametros[`p${i}`] = p;
    });
    if (condiciones.length === 0) return [];
    const filas = await this.clientes
      .createQueryBuilder("c")
      .select(["c.id", "c.nombreCompleto", "c.telefono", "c.email", "c.ci"])
      .where("c.abogado_id = :abogadoId")
      .andWhere(`(${condiciones.join(" OR ")})`)
      .setParameters(parametros)
      .limit(MAX_CANDIDATOS_DUPLICADOS)
      .getMany();
    return filas.map((c) => ({
      id: c.id,
      nombreCompleto: c.nombreCompleto,
      telefono: c.telefono ?? null,
      email: c.email ?? null,
      ci: c.ci ?? null,
    }));
  }
}
