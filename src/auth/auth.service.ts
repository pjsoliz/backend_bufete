import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { JwtService } from "@nestjs/jwt";
import { InjectRepository } from "@nestjs/typeorm";
import * as bcrypt from "bcrypt";
import { MoreThan, Repository } from "typeorm";
import { esViolacionUnica } from "../common/utils/violacion-unica";
import { QueryDeepPartialEntity } from "typeorm/query-builder/QueryPartialEntity";
import { crearTokenEnlace, huellaEnlace, MINUTOS_RECUPERAR, PAUSA_RECUPERAR_MIN } from "../common/utils/enlace-acceso";
import { hashPassword } from "../common/utils/password";
import { Usuario } from "../entities/usuario.entity";
import { CorreoService } from "../modules/correo/correo.service";
import { JwtPayload, USO_DESAFIO } from "./auth.types";
import { DosPasosService } from "./dos-pasos.service";
import {
  ActualizarPerfilDto,
  CambiarContrasenaDto,
  DefinirContrasenaDto,
  DesafioDosPasosDto,
  LoginCodigoDto,
  LoginDto,
  LoginResponseDto,
} from "./dto/auth.dto";

/** Hash de relleno: se compara igualmente cuando el correo no existe, para que el tiempo de respuesta no lo delate. */
const HASH_RELLENO = bcrypt.hashSync("relleno-sin-uso", 10);

/** Campos del usuario que se devuelven al consultar o editar el perfil propio (nunca la contraseña). */
const CAMPOS_PERFIL: (keyof Usuario)[] = ["id", "nombreCompleto", "email", "rol", "activo", "ultimoAcceso"];

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
    private readonly jwtService: JwtService,
    private readonly correo: CorreoService,
    private readonly dosPasos: DosPasosService,
  ) {}

  async login({ email, password }: LoginDto): Promise<LoginResponseDto | DesafioDosPasosDto> {
    const usuario = await this.buscarPorEmail(email);
    // Primero la contraseña: no se revela que una cuenta existe (ni que está inactiva) a quien no la conoce.
    const coincide = await bcrypt.compare(password, usuario?.password ?? HASH_RELLENO);
    if (!usuario || !coincide) {
      throw new UnauthorizedException("Credenciales inválidas");
    }
    if (!usuario.activo) {
      throw new UnauthorizedException("Usuario inactivo");
    }
    if ((await this.dosPasos.estado(usuario.id)).activo) {
      return { requiereCodigo: true, desafio: this.firmar(usuario, true) };
    }
    return this.abrirSesion(usuario);
  }

  async loginConCodigo({ desafio, codigo }: LoginCodigoDto): Promise<LoginResponseDto> {
    const datos = await this.jwtService.verifyAsync<JwtPayload>(desafio).catch(() => null);
    const usuario = datos?.uso === USO_DESAFIO ? await this.usuarioRepository.findOne({ where: { id: datos.sub, activo: true } }) : null;
    // Si la contraseña cambió entretanto, hay que empezar de nuevo.
    if (!usuario || datos.tv !== (usuario.tokenVersion ?? 0)) {
      throw new UnauthorizedException({ statusCode: 401, error: "Unauthorized", codigo: "desafio_caducado", message: "Se agotó el tiempo. Escribe tu contraseña otra vez." });
    }
    await this.dosPasos.exigirCodigo(usuario.id, codigo);
    return this.abrirSesion(usuario);
  }

  private firmar(usuario: Usuario, desafio = false): string {
    const payload: JwtPayload = { sub: usuario.id, email: usuario.email, rol: usuario.rol, tv: usuario.tokenVersion ?? 0 };
    return desafio ? this.jwtService.sign({ ...payload, uso: USO_DESAFIO }, { expiresIn: "5m" }) : this.jwtService.sign(payload);
  }

  private async abrirSesion(usuario: Usuario): Promise<LoginResponseDto> {
    await this.usuarioRepository.update(usuario.id, {
      ultimoAcceso: new Date(),
    });

    return {
      access_token: this.firmar(usuario),
      user: {
        id: usuario.id,
        nombreCompleto: usuario.nombreCompleto,
        email: usuario.email,
        rol: usuario.rol,
      },
    };
  }

  /** Cierra todas las sesiones de la cuenta y devuelve un token nuevo para quien lo pidió. */
  async renovarSesion(userId: string): Promise<string> {
    await this.usuarioRepository.update(userId, { tokenVersion: () => '"token_version" + 1' });
    return this.firmar(await this.usuarioRepository.findOneByOrFail({ id: userId }));
  }

  get recuperarPorCorreo(): boolean {
    return this.correo.activo;
  }

  /** Aviso de seguridad al dueño de la cuenta. */
  async avisarCuenta(userId: string, asunto: string, texto: string): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({ where: { id: userId } });
    if (usuario) void this.correo.avisar(usuario, asunto, texto);
  }

  /** Trabaja por detrás: quien lo pide no recibe ninguna pista de si la cuenta existe. */
  pedirRecuperacion(email: string): void {
    if (!this.correo.activo) throw new ServiceUnavailableException("La recuperación por correo no está disponible. Pide un enlace al administrador.");
    this.recuperar(email).catch(() => this.logger.error("No se pudo enviar un correo de recuperación"));
  }

  private async recuperar(email: string): Promise<void> {
    const usuario = await this.buscarPorEmail(email);
    if (!usuario?.activo) return;
    const token = crearTokenEnlace();
    const minutos = (n: number): Date => new Date(Date.now() + n * 60_000);
    // La condición va en el UPDATE: varias peticiones a la vez mandan un solo correo.
    const { affected } = await this.usuarioRepository
      .createQueryBuilder()
      .update()
      .set({ enlaceHuella: huellaEnlace(token), enlaceCaduca: minutos(MINUTOS_RECUPERAR) })
      .where("id = :id AND (enlaceCaduca IS NULL OR enlaceCaduca NOT BETWEEN :reciente AND :maximo)", {
        id: usuario.id,
        reciente: minutos(MINUTOS_RECUPERAR - PAUSA_RECUPERAR_MIN),
        maximo: minutos(MINUTOS_RECUPERAR + 1),
      })
      .execute();
    if (!affected) return;
    await this.correo.enviarEnlace(usuario, token, "recuperar", "1 hora");
    this.logger.log(`Correo de recuperación enviado al usuario ${usuario.id}`);
  }

  async getProfile(userId: string): Promise<Usuario> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: userId },
      select: CAMPOS_PERFIL,
    });
    if (!usuario) {
      throw new BadRequestException("Usuario no encontrado");
    }
    return usuario;
  }

  /**
   * Cambia el nombre y/o el correo de la propia cuenta. Cambiar el correo exige la contraseña actual (`actual`), se guarda
   * en minúsculas y cierra las sesiones (sube la versión de sesión). Un correo ya usado responde 409 `email_en_uso`.
   */
  async actualizarPerfil(userId: string, dto: ActualizarPerfilDto): Promise<Usuario> {
    const usuario = await this.usuarioRepository.findOne({ where: { id: userId } });
    if (!usuario) throw new UnauthorizedException("Usuario no autorizado");

    const cambios: QueryDeepPartialEntity<Usuario> = {};
    if (dto.nombreCompleto !== undefined) {
      const nombre = dto.nombreCompleto.trim();
      if (nombre === "") throw new BadRequestException("El nombre no puede estar vacío");
      cambios.nombreCompleto = nombre;
    }

    let cambiaEmail = false;
    if (dto.email !== undefined) {
      const email = dto.email.trim().toLowerCase();
      cambiaEmail = email !== usuario.email.toLowerCase();
      if (cambiaEmail) {
        if (!dto.actual) {
          throw new BadRequestException({
            statusCode: 400,
            error: "Bad Request",
            codigo: "contrasena_requerida",
            message: "Para cambiar el correo debes indicar tu contraseña actual",
          });
        }
        if (!(await bcrypt.compare(dto.actual, usuario.password))) {
          throw this.contrasenaActualIncorrecta();
        }
        const otro = await this.buscarPorEmail(email);
        if (otro && otro.id !== userId) throw this.emailEnUso();
        cambios.email = email;
        // Las sesiones abiertas se cierran: el correo es la llave de entrada de la cuenta.
        cambios.tokenVersion = () => '"token_version" + 1';
      }
    }

    if (Object.keys(cambios).length > 0) {
      try {
        await this.usuarioRepository.update(userId, cambios);
      } catch (error) {
        // Otra petición tomó el mismo correo entre la comprobación y el guardado.
        if (esViolacionUnica(error)) {
          throw this.emailEnUso();
        }
        throw error;
      }
      this.logger.log(
        `El usuario ${userId} actualizó su perfil${cambiaEmail ? " (cambió el correo: sesiones cerradas)" : ""}`,
      );
    }
    if (cambiaEmail) void this.correo.avisar(usuario, "Cambió el correo de tu cuenta", `Ahora se entra con ${dto.email.trim().toLowerCase()}.`);
    return this.getProfile(userId);
  }

  /**
   * Cambia la contraseña propia. Sube la versión de sesión: todos los tokens emitidos antes (también el actual)
   * dejan de valer y hay que iniciar sesión de nuevo.
   */
  async cambiarContrasena(userId: string, dto: CambiarContrasenaDto): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({ where: { id: userId } });
    if (!usuario) throw new UnauthorizedException("Usuario no autorizado");
    if (!(await bcrypt.compare(dto.actual, usuario.password))) {
      throw this.contrasenaActualIncorrecta();
    }
    if (dto.nueva === dto.actual) {
      throw new BadRequestException({
        statusCode: 400,
        error: "Bad Request",
        codigo: "contrasena_igual",
        message: "La contraseña nueva debe ser distinta de la actual",
      });
    }
    await this.usuarioRepository.update(userId, {
      password: await hashPassword(dto.nueva),
      tokenVersion: () => '"token_version" + 1',
      enlaceHuella: null,
      enlaceCaduca: null,
    });
    this.logger.log(`El usuario ${userId} cambió su contraseña`);
    void this.correo.avisar(usuario, "Cambió tu contraseña", "La contraseña de tu cuenta se cambió y se cerraron todas las sesiones.");
  }

  /** Vuelve a pedir la contraseña antes de algo delicado (exportar o borrar los datos). 400 si no coincide. */
  async comprobarContrasena(userId: string, contrasena: string): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({ where: { id: userId } });
    if (!usuario || !(await bcrypt.compare(contrasena, usuario.password))) throw this.contrasenaActualIncorrecta();
  }

  /** El mismo mensaje para un enlace inventado, usado o caducado. La condición va en el UPDATE: solo se usa una vez. */
  async definirContrasena({ token, nueva }: DefinirContrasenaDto): Promise<void> {
    const huella = huellaEnlace(token);
    const usuario = await this.usuarioRepository.findOne({ where: { enlaceHuella: huella } });
    const { affected } = await this.usuarioRepository.update(
      { enlaceHuella: huella, enlaceCaduca: MoreThan(new Date()), activo: true },
      {
        password: await hashPassword(nueva),
        tokenVersion: () => '"token_version" + 1',
        enlaceHuella: null,
        enlaceCaduca: null,
      },
    );
    if (!affected) {
      throw new BadRequestException({
        statusCode: 400,
        error: "Bad Request",
        codigo: "enlace_invalido",
        message: "El enlace ya se usó o caducó. Pide uno nuevo.",
      });
    }
    this.logger.log("Una cuenta definió su contraseña con un enlace de acceso");
    if (usuario) void this.correo.avisar(usuario, "Tu contraseña está lista", "Se creó una contraseña nueva para tu cuenta con el enlace que recibiste.");
  }

  /** Búsqueda del correo sin distinguir mayúsculas. */
  private buscarPorEmail(email: string): Promise<Usuario | null> {
    return this.usuarioRepository
      .createQueryBuilder("u")
      .where("lower(u.email) = lower(:email)", { email: email.trim() })
      .getOne();
  }

  private contrasenaActualIncorrecta(): BadRequestException {
    return new BadRequestException({
      statusCode: 400,
      error: "Bad Request",
      codigo: "contrasena_actual_incorrecta",
      message: "La contraseña actual no es correcta",
    });
  }

  private emailEnUso(): ConflictException {
    return new ConflictException({
      statusCode: 409,
      error: "Conflict",
      codigo: "email_en_uso",
      message: "El email ya está registrado",
    });
  }
}
