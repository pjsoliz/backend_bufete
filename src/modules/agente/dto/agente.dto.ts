import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import { CitaVerificada } from "../../../entities/ia-borrador.entity";
import { EstadoMensaje, RolMensaje, TipoReferencia } from "../../../entities/ia-mensaje.entity";
import { SalidaEspecialista } from "../../ia/chat-tipos";
import { TIPOS_ESCRITO_REQUISITOS, TipoEscritoRequisitos } from "../requisitos-escrito";

/** Máximo de caracteres del texto de un mensaje del abogado. */
export const MAX_TEXTO_MENSAJE = 4000;
/** Cota de sanidad del cuerpo (más allá es 400); entre 4000 y esta cota la respuesta es 413. */
export const MAX_TEXTO_MENSAJE_COTA = 40_000;
export const TITULO_POR_DEFECTO = "Nueva conversación";
export const TIPOS_VINCULO = ["analisis", "flujo", "borrador", "admision", "revision"] as const;

export class CrearConversacionDto {
  @IsOptional()
  @IsUUID("4")
  casoId?: string;

  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/, { message: "El título no puede ser solo espacios" })
  titulo?: string;

  /** Solo el admin lo indica (y solo sin caso); para un abogado se toma del token. */
  @IsOptional()
  @IsUUID("4")
  abogadoId?: string;
}

export class ActualizarConversacionDto {
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(120)
  @Matches(/\S/, { message: "El título no puede ser solo espacios" })
  titulo?: string;

  /** Clave de una especialidad disponible; `null` la deja por determinar (el enrutador vuelve a decidir). */
  @IsOptional()
  @ValidateIf((_o, v) => v !== null)
  @IsString()
  @MaxLength(30)
  especialidad?: string | null;
}

export class EnviarMensajeDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(MAX_TEXTO_MENSAJE_COTA)
  texto: string;

  /** Huella (HMAC hex de 64) del texto anónimo que el abogado confirmó. */
  @IsOptional()
  @IsString()
  @Matches(/^[0-9a-f]{64}$/, { message: "La huella debe ser hexadecimal de 64 caracteres" })
  huella?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsUUID("4", { each: true })
  documentoIds?: string[];
}

export class VincularDto {
  @IsIn(TIPOS_VINCULO)
  tipo: TipoReferencia;

  @IsUUID("4")
  referenciaId: string;
}

export class ListarConversacionesQueryDto {
  @IsOptional()
  @IsUUID("4")
  casoId?: string;
}

export class RequisitosQueryDto {
  @IsIn(TIPOS_ESCRITO_REQUISITOS)
  tipoEscrito: TipoEscritoRequisitos;
}

/* ---------------- Respuestas ---------------- */

export interface EspecialidadVista {
  clave: string;
  nombre: string;
  disponible: boolean;
  normas: { nombre: string; articulos: number }[];
}

export interface ConversacionResumen {
  id: string;
  titulo: string;
  casoId: string | null;
  casoCodigo: string | null;
  especialidad: string | null;
  ultimoMensajeEn: Date;
  procesando: boolean;
}

/** Respuesta del especialista, ya rehidratada para su dueño. */
export interface RespuestaVista {
  texto: string;
  faltantes: string[];
  fuentesNoVerificables: string[];
  accionSugerida: SalidaEspecialista["accionSugerida"];
  confianza: string;
}

export interface MensajeVista {
  id: string;
  rol: RolMensaje;
  estado: EstadoMensaje;
  errorCodigo: string | null;
  especialidad: string | null;
  createdAt: Date;
  /** Solo en los mensajes del abogado (rehidratado); null en los demás. */
  texto: string | null;
  respuesta: RespuestaVista | null;
  /** Todas las citas del mensaje con su verificación. */
  citas: CitaVerificada[];
  /**
   * Las citas `no_verificada` o `derogada`: el texto de la respuesta no debe tomarse como fundamento de ellas; el front las
   * lista aparte como «A comprobar».
   */
  citasACuidar: CitaVerificada[];
  referencia: { tipo: TipoReferencia; id: string; estado: string } | null;
  advertencias: string[];
}

export interface ConversacionVista {
  id: string;
  titulo: string;
  casoId: string | null;
  especialidad: string | null;
  mensajes: MensajeVista[];
}

export interface EnvioMensajeVista {
  mensajeAbogado: MensajeVista;
  respuesta: MensajeVista;
}
