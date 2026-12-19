import { ApiPropertyOptional } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsDefined,
  IsEmail,
  IsEnum,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Matches,
  Min,
  ValidateIf,
  ValidateNested,
} from "class-validator";
import { URGENCIAS } from "../../citas/citas.constants";
import { Caso } from "../../../entities/caso.entity";
import { PRIORIDADES_CASO } from "../../casos/dto/caso.dto";
import { DocumentoResumen } from "../../documentos/dto/documento.dto";
import { Duplicado } from "../duplicados";

export class CrearAdmisionDto {
  /** Obligatorio para el admin; para un abogado se toma del token. */
  @ApiPropertyOptional()
  @IsUUID("4", { message: "El ID del abogado debe ser un UUID válido" })
  @IsOptional()
  abogadoId?: string;
}

export class PropuestaQueryDto {
  /** Índice (desde 0) de la parte de `partes` que es el cliente. */
  @ApiPropertyOptional({ minimum: 0, maximum: 19 })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(19)
  @Type(() => Number)
  parte?: number;
}

export class ClienteNuevoDto {
  @IsString()
  @IsNotEmpty({ message: "El nombre completo es requerido" })
  @MaxLength(255)
  nombreCompleto: string;

  @IsString()
  @IsOptional()
  @MaxLength(20)
  telefono?: string;

  @IsEmail({}, { message: "El email debe ser válido" })
  @IsOptional()
  @MaxLength(255)
  email?: string;
}

/** Exactamente uno de los dos: `id` (cliente existente del mismo abogado) o `nuevo`. */
export class ClienteConfirmarDto {
  @IsUUID("4")
  @IsOptional()
  id?: string;

  @ValidateNested()
  @Type(() => ClienteNuevoDto)
  @IsOptional()
  nuevo?: ClienteNuevoDto;
}

export class CasoConfirmarDto {
  @IsString()
  @IsNotEmpty({ message: "El título del caso es requerido" })
  @MaxLength(255)
  titulo: string;

  @IsString()
  @IsOptional()
  @MaxLength(10000)
  descripcion?: string;

  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsUUID("4")
  @IsOptional()
  tipoCasoId?: string;

  @IsEnum(PRIORIDADES_CASO)
  @IsOptional()
  prioridad?: string;

  @IsString()
  @IsOptional()
  @MaxLength(255)
  juzgado?: string;

  @IsString()
  @IsOptional()
  @MaxLength(100)
  nurej?: string;
}

export class ConfirmarAdmisionDto {
  @ValidateNested()
  @Type(() => ClienteConfirmarDto)
  @IsNotEmpty()
  cliente: ClienteConfirmarDto;

  @ValidateNested()
  @Type(() => CasoConfirmarDto)
  @IsNotEmpty()
  caso: CasoConfirmarDto;
}

/** Cita de primera atención que se crea junto con el caso (admisión ampliada). */
export class CitaConfirmarDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: "La fecha debe estar en formato YYYY-MM-DD" })
  fecha: string;

  @IsString()
  @Matches(/^([01]\d|2[0-3]):([0-5]\d)$/, { message: "La hora debe estar en formato HH:MM" })
  hora: string;

  @IsUUID("4")
  @IsOptional()
  tipoCitaId?: string;

  @IsUUID("4")
  @IsOptional()
  oficinaId?: string;

  @IsString()
  @IsOptional()
  @MaxLength(2000)
  descripcion?: string;

  @IsIn(URGENCIAS, { message: "La urgencia debe ser: alta, media o baja" })
  @IsOptional()
  urgencia?: string;
}

/** `POST /admisiones/:id/confirmar-todo`: cliente principal, otros clientes, caso y cita en un solo paso. */
export class ConfirmarTodoDto {
  @ValidateNested()
  @Type(() => ClienteConfirmarDto)
  @IsNotEmpty()
  cliente: ClienteConfirmarDto;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => ClienteConfirmarDto)
  clientesAdicionales?: ClienteConfirmarDto[];

  @ValidateNested()
  @Type(() => CasoConfirmarDto)
  @IsNotEmpty()
  caso: CasoConfirmarDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => CitaConfirmarDto)
  cita?: CitaConfirmarDto;
}

/* ---------------- Confirmación por pasos ---------------- */

export const MODOS_CLIENTE_PASOS = ["existente", "nuevo"] as const;
export const MODOS_CASO_PASOS = ["existente", "nuevo", "omitir"] as const;

/** Paso «cliente»: uno existente del abogado (`clienteId`) o uno nuevo (`datos`). */
export class PasoClienteDto {
  @IsIn(MODOS_CLIENTE_PASOS, { message: "El modo del cliente debe ser: existente o nuevo" })
  modo: (typeof MODOS_CLIENTE_PASOS)[number];

  @ValidateIf((o: PasoClienteDto) => o.modo === "existente")
  @IsUUID("4", { message: "El ID del cliente debe ser un UUID válido" })
  clienteId?: string;

  @ValidateIf((o: PasoClienteDto) => o.modo === "nuevo")
  @IsDefined({ message: "Faltan los datos del cliente nuevo" })
  @ValidateNested()
  @Type(() => ClienteNuevoDto)
  datos?: ClienteNuevoDto;
}

/** Paso «caso»: uno existente del cliente (`casoId`), uno nuevo (`datos`) u omitirlo. */
export class PasoCasoDto {
  @IsIn(MODOS_CASO_PASOS, { message: "El modo del caso debe ser: existente, nuevo u omitir" })
  modo: (typeof MODOS_CASO_PASOS)[number];

  @ValidateIf((o: PasoCasoDto) => o.modo === "existente")
  @IsUUID("4", { message: "El ID del caso debe ser un UUID válido" })
  casoId?: string;

  @ValidateIf((o: PasoCasoDto) => o.modo === "nuevo")
  @IsDefined({ message: "Faltan los datos del caso nuevo" })
  @ValidateNested()
  @Type(() => CasoConfirmarDto)
  datos?: CasoConfirmarDto;
}

/** Datos de la cita del paso «cita». El área y el tipo de caso se toman del caso si no se indican. */
export class CitaPasoDatosDto extends CitaConfirmarDto {
  @IsUUID("4")
  @IsOptional()
  areaDerechoId?: string;

  @IsUUID("4")
  @IsOptional()
  tipoCasoId?: string;
}

export class PasoCitaDto {
  @IsDefined({ message: "Faltan los datos de la cita" })
  @ValidateNested()
  @Type(() => CitaPasoDatosDto)
  datos: CitaPasoDatosDto;
}

/**
 * `POST /admisiones/:id/confirmar-pasos`: cada parte es opcional salvo el cliente. Sin `caso` equivale a
 * `{modo: 'omitir'}`; sin `cita` (o `null`) no se agenda nada.
 */
export class ConfirmarPasosDto {
  @IsDefined({ message: "Indica el cliente" })
  @ValidateNested()
  @Type(() => PasoClienteDto)
  cliente: PasoClienteDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => PasoCasoDto)
  caso?: PasoCasoDto;

  @IsOptional()
  @ValidateNested()
  @Type(() => PasoCitaDto)
  cita?: PasoCitaDto | null;
}

/* ---------------- Respuestas ---------------- */

export interface ConfirmarPasosRespuesta {
  /** `confirmada`: caso nuevo activo o documentos pasados a un caso existente; `cerrada`: sin caso (la admisión y sus documentos se eliminaron). */
  admision: "confirmada" | "cerrada";
  cliente: { id: string; nombreCompleto: string; nuevo: boolean };
  /** Caso nuevo o caso existente al que pasaron los documentos; null si se omitió el caso. */
  caso: { id: string; codigoCaso: string; titulo: string; estado: string; nuevo: boolean } | null;
  cita: { id: string; fecha: string; hora: string } | null;
  /** Documentos que pasaron al caso existente (en un caso nuevo, todos los de la admisión siguen en él). */
  documentosMovidos: number;
  /** Documentos eliminados: todos si se omitió el caso; los repetidos si el caso ya tenía el mismo archivo. */
  documentosDescartados: number;
}

/** Caso activo del cliente coincidente, para ofrecer agregarle los documentos de la admisión. */
export interface CasoCandidato {
  id: string;
  codigoCaso: string;
  titulo: string;
  estado: string;
  prioridad: string;
  tipoCaso: string | null;
  createdAt: Date;
}

/** Candidatos de la propuesta: el cliente que más coincide y sus casos activos (vacío si no hay coincidencia). */
export interface CandidatosAdmision {
  cliente: Duplicado | null;
  casos: CasoCandidato[];
}

export interface ConfirmarTodoRespuesta {
  caso: Caso;
  clientes: { id: string; nombreCompleto: string; nuevo: boolean; principal: boolean }[];
  cita: { id: string; fecha: string; hora: string } | null;
}

/** Cita de primera atención sugerida en la propuesta (el abogado la confirma o la cambia). */
export interface PropuestaCita {
  descripcion: string;
  urgencia: string;
  fechaSugerida: string;
  horaSugerida: string;
  tipoCitaId: string | null;
  areaDerechoId: string | null;
  tipoCasoId: string | null;
}

export interface ParteVista extends ParteReal {
  /** El rol de la parte (demandante, solicitante, cliente...) sugiere que es quien contrata al abogado. */
  esClienteProbable: boolean;
}

export type EstadoAnonimizacionAdmision =
  | "sin_documentos"
  | "sin_anonimizar"
  | "borrador"
  | "revisado";

/** Resumen de una tarea del agente (sin resultado: la propuesta se pide a `/propuesta`). */
export interface TareaAdmisionResumen {
  id: string;
  estado: "en_cola" | "procesando" | "completada" | "fallida";
  errorCodigo: string | null;
  promptVersion: string;
  documentoIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

export interface AdmisionCreada {
  id: string;
  codigoProvisional: string;
  createdAt: Date;
}

export interface AdmisionListada {
  id: string;
  codigoProvisional: string;
  abogadoId: string;
  createdAt: Date;
  numeroDocumentos: number;
  estadoAnonimizacion: EstadoAnonimizacionAdmision;
  ultimaTarea: Pick<TareaAdmisionResumen, "id" | "estado" | "errorCodigo"> | null;
}

export interface AdmisionDetalle {
  id: string;
  codigoProvisional: string;
  abogadoId: string;
  createdAt: Date;
  documentos: DocumentoResumen[];
  estadoAnonimizacion: EstadoAnonimizacionAdmision;
  ultimaTarea: TareaAdmisionResumen | null;
}

export interface ParteReal {
  rol: string;
  nombre: string;
  telefono: string | null;
  correo: string | null;
}

export interface PropuestaAdmision {
  partes: ParteVista[];
  /** Índice de `partes` que se propone como cliente (null si no hay partes). */
  parteCliente: number | null;
  cliente: { nombreCompleto: string; telefono: string | null; email: string | null };
  caso: {
    titulo: string;
    descripcion: string;
    tipoProceso: string;
    areaDerechoId: string | null;
    tipoCasoId: string | null;
    juzgado: string | null;
    nurej: string | null;
    prioridad: string;
  };
  hechos: string[];
  fechasClave: { fecha: string; descripcion: string }[];
  hijos: { cantidad: number | null; edades: string[] };
  bienes: string[];
  camposFaltantes: string[];
  confianza: { tipoProceso: number; partes: number; hechos: number };
  advertencias: string[];
  duplicados: Duplicado[];
  /** Cliente coincidente (el primero de `duplicados`) y sus casos activos. */
  candidatos: CandidatosAdmision;
  /** Cita de primera atención sugerida (fecha mencionada si es futura y hábil; si no, el próximo día hábil a las 09:00). */
  cita: PropuestaCita;
}
