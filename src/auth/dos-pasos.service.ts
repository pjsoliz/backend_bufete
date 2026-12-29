import { createHmac, randomBytes } from "node:crypto";
import { BadRequestException, ConflictException, HttpException, HttpStatus, Injectable, Logger, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { InjectDataSource } from "@nestjs/typeorm";
import { toDataURL } from "qrcode";
import { DataSource } from "typeorm";
import { cifrar, descifrar, leerClave } from "../modules/anonimizacion/cifrado";
import { aBase32, crearSecreto, verificarTotp } from "./totp";

const EMISOR = "Genesis Integrales";
const CODIGOS_RESPALDO = 10;
const MAX_FALLOS = 5;
const BLOQUEO_MIN = 15;

interface FilaDosPasos {
  secreto: string;
  activadoEn: Date | null;
  ultimoPaso: string;
  codigos: string[];
  fallos: number;
  bloqueado: boolean;
}

export interface EstadoDosPasos {
  activo: boolean;
  activadoEn: string | null;
  codigosRestantes: number;
}

type Resultado = "correcto" | "incorrecto" | "bloqueado";

const LEER = `SELECT secreto_cifrado AS secreto, activado_en AS "activadoEn", ultimo_paso AS "ultimoPaso", codigos_respaldo AS codigos,
                     fallos, COALESCE(bloqueado_hasta > now(), FALSE) AS bloqueado
                FROM dos_pasos WHERE usuario_id = $1`;

const aad = (usuarioId: string): string => `dos-pasos:${usuarioId}`;

/** Verificación en dos pasos con una app de códigos. El secreto se guarda cifrado y los códigos de respaldo, como huella. */
@Injectable()
export class DosPasosService {
  private readonly logger = new Logger(DosPasosService.name);

  constructor(
    private readonly config: ConfigService,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  async estado(usuarioId: string): Promise<EstadoDosPasos> {
    const [f]: FilaDosPasos[] = await this.dataSource.query(LEER, [usuarioId]);
    const activo = !!f?.activadoEn;
    return { activo, activadoEn: activo ? f.activadoEn.toISOString() : null, codigosRestantes: activo ? f.codigos.length : 0 };
  }

  /** Secreto nuevo, pendiente de confirmar con un código. Repetirlo descarta el anterior sin confirmar. */
  async iniciar(usuarioId: string, email: string): Promise<{ secreto: string; qr: string }> {
    const secreto = crearSecreto();
    const filas: unknown[] = await this.dataSource.query(
      `INSERT INTO dos_pasos (usuario_id, secreto_cifrado) VALUES ($1, $2)
       ON CONFLICT (usuario_id) DO UPDATE SET secreto_cifrado = EXCLUDED.secreto_cifrado, ultimo_paso = 0, fallos = 0, bloqueado_hasta = NULL
             WHERE dos_pasos.activado_en IS NULL
       RETURNING usuario_id`,
      [usuarioId, cifrar(secreto, this.clave(), aad(usuarioId))],
    );
    if (filas.length === 0) throw new ConflictException("La verificación en dos pasos ya está activa");
    const uri = `otpauth://totp/${encodeURIComponent(`${EMISOR}:${email}`)}?secret=${secreto}&issuer=${encodeURIComponent(EMISOR)}`;
    return { secreto, qr: await toDataURL(uri, { margin: 1, width: 220 }) };
  }

  /** Confirma que la app quedó bien configurada y entrega los códigos de respaldo: solo se ven esta vez. */
  async activar(usuarioId: string, codigo: string): Promise<string[]> {
    const { activo } = await this.estado(usuarioId);
    if (activo) throw new ConflictException("La verificación en dos pasos ya está activa");
    await this.exigirCodigo(usuarioId, codigo);
    const codigos = Array.from({ length: CODIGOS_RESPALDO }, () => aBase32(randomBytes(10)).slice(0, 10).replace(/(.{5})/, "$1-"));
    await this.dataSource.query("UPDATE dos_pasos SET activado_en = now(), codigos_respaldo = $2 WHERE usuario_id = $1", [
      usuarioId,
      codigos.map((c) => this.huella(c)),
    ]);
    this.logger.log(`El usuario ${usuarioId} activó la verificación en dos pasos`);
    return codigos;
  }

  async desactivar(usuarioId: string, codigo: string): Promise<void> {
    await this.exigirCodigo(usuarioId, codigo);
    await this.dataSource.query("DELETE FROM dos_pasos WHERE usuario_id = $1", [usuarioId]);
    this.logger.log(`El usuario ${usuarioId} desactivó la verificación en dos pasos`);
  }

  /** 400 si no es válido; 429 tras 5 fallos seguidos, durante 15 minutos. */
  async exigirCodigo(usuarioId: string, codigo: string): Promise<void> {
    const resultado = await this.comprobar(usuarioId, codigo.trim().toUpperCase());
    if (resultado === "correcto") return;
    if (resultado === "bloqueado") {
      throw new HttpException(
        { statusCode: 429, error: "Too Many Requests", codigo: "dos_pasos_bloqueado", message: `Demasiados códigos incorrectos. Espera ${BLOQUEO_MIN} minutos.` },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
    throw new BadRequestException({
      statusCode: 400,
      error: "Bad Request",
      codigo: "codigo_incorrecto",
      message: "El código no es correcto o ya se usó. Espera al siguiente e inténtalo de nuevo.",
    });
  }

  /** Con la fila bloqueada: dos intentos a la vez no gastan el mismo código ni se saltan el contador. */
  private comprobar(usuarioId: string, codigo: string): Promise<Resultado> {
    return this.dataSource.transaction(async (em) => {
      const [f]: FilaDosPasos[] = await em.query(`${LEER} FOR UPDATE`, [usuarioId]);
      if (!f) return "incorrecto";
      if (f.bloqueado) return "bloqueado";
      const paso = verificarTotp(descifrar(f.secreto, this.clave(), aad(usuarioId)), codigo, Number(f.ultimoPaso));
      const huella = this.huella(codigo);
      if (paso !== null) {
        await em.query("UPDATE dos_pasos SET ultimo_paso = $2, fallos = 0, bloqueado_hasta = NULL WHERE usuario_id = $1", [usuarioId, paso]);
        return "correcto";
      }
      if (f.codigos.includes(huella)) {
        await em.query(
          "UPDATE dos_pasos SET codigos_respaldo = array_remove(codigos_respaldo, $2), fallos = 0, bloqueado_hasta = NULL WHERE usuario_id = $1",
          [usuarioId, huella],
        );
        return "correcto";
      }
      const agotado = f.fallos + 1 >= MAX_FALLOS;
      await em.query(
        "UPDATE dos_pasos SET fallos = $2, bloqueado_hasta = CASE WHEN $3 THEN now() + make_interval(mins => $4) END WHERE usuario_id = $1",
        [usuarioId, agotado ? 0 : f.fallos + 1, agotado, BLOQUEO_MIN],
      );
      if (agotado) this.logger.warn(`Demasiados códigos incorrectos en la cuenta ${usuarioId}`);
      return agotado ? "bloqueado" : "incorrecto";
    });
  }

  private huella(codigo: string): string {
    return createHmac("sha256", this.clave()).update(`respaldo:${codigo.replace(/-/g, "")}`).digest("hex");
  }

  private clave(): Buffer {
    const clave = leerClave(this.config.get("ANONIMIZACION_CLAVE"));
    if (!clave) throw new ServiceUnavailableException("Falta ANONIMIZACION_CLAVE en el servidor");
    return clave;
  }
}
