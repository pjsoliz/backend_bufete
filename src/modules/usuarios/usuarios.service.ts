import {
  BadGatewayException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, ILike, Repository } from "typeorm";
import { patronContiene } from "../../common/utils/like";
import { esViolacionUnica } from "../../common/utils/violacion-unica";
import { caducidadEnlace, CONTRASENA_SIN_DEFINIR, crearTokenEnlace, huellaEnlace } from "../../common/utils/enlace-acceso";
import { sinPassword, UsuarioPublico } from "../../common/utils/usuario";
import { Usuario } from "../../entities/usuario.entity";
import { CorreoService } from "../correo/correo.service";
import { SuscripcionesService } from "../suscripciones/suscripciones.service";
import { CreateUsuarioDto, UpdateUsuarioDto } from "./dto/usuario.dto";
import { CUERPO_CON_EXPEDIENTES, tieneExpedientes } from "../../common/utils/expedientes";
import { Abogado } from "../../entities/abogado.entity";

/** Campos que se devuelven al consultar usuarios: nunca incluyen la contraseña. */
const CAMPOS_PUBLICOS: (keyof Usuario)[] = [
  "id",
  "nombreCompleto",
  "email",
  "rol",
  "activo",
  "ultimoAcceso",
  "createdAt",
];

/** `enviadoA` si salió por correo (el administrador no ve el enlace) o `token` para entregarlo a mano. */
export type EnlaceCreado = { caduca: string; token: string } | { caduca: string; enviadoA: string };

@Injectable()
export class UsuariosService {
  private readonly logger = new Logger(UsuariosService.name);

  constructor(
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
    private readonly suscripciones: SuscripcionesService,
    private readonly correo: CorreoService,
  ) {}

  async create(dto: CreateUsuarioDto): Promise<UsuarioPublico> {
    if (dto.rol === "admin") {
      throw new ForbiddenException(
        "No se puede crear un usuario con rol Administrador",
      );
    }
    await this.asegurarEmailLibre(dto.email);

    const usuario = this.usuarioRepository.create({
      ...dto,
      password: CONTRASENA_SIN_DEFINIR,
      rol: dto.rol || "abogado",
      activo: dto.activo ?? true,
    });
    // La cuenta nace con su periodo de prueba: si algo falla, no queda una sin la otra.
    const creado = await this.conEmailUnico(() =>
      this.usuarioRepository.manager.transaction(async (em) => {
        const guardado = await em.save(usuario);
        await this.suscripciones.iniciarPrueba(em, guardado.id);
        return guardado;
      }),
    );
    return sinPassword(creado);
  }

  findAll(activo?: boolean, busqueda?: string): Promise<Usuario[]> {
    const base: FindOptionsWhere<Usuario> = {};
    if (activo !== undefined) base.activo = activo;

    const where: FindOptionsWhere<Usuario> | FindOptionsWhere<Usuario>[] =
      busqueda
        ? [
            { ...base, nombreCompleto: ILike(patronContiene(busqueda)) },
            { ...base, email: ILike(patronContiene(busqueda)) },
          ]
        : base;

    return this.usuarioRepository.find({
      where,
      select: CAMPOS_PUBLICOS,
      order: { nombreCompleto: "ASC" },
    });
  }

  async findOne(id: string): Promise<Usuario> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id },
      select: CAMPOS_PUBLICOS,
    });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }
    return usuario;
  }

  async update(id: string, dto: UpdateUsuarioDto): Promise<Usuario> {
    const anterior = await this.findOne(id);
    if (dto.email) {
      await this.asegurarEmailLibre(dto.email, id);
    }

    await this.conEmailUnico(() => this.usuarioRepository.update(id, { ...dto }));
    // Al buzón de antes: es donde lo leerá su dueño si no lo pidió él.
    if (dto.email && dto.email.toLowerCase() !== anterior.email.toLowerCase()) {
      void this.correo.avisar(anterior, "Cambió el correo de tu cuenta", `El administrador lo cambió a ${dto.email}.`);
    }
    return this.findOne(id);
  }

  /**
   * Enlace de un solo uso para que el dueño de la cuenta defina su contraseña. El administrador no la fija ni la conoce;
   * la anterior sigue valiendo hasta que se use el enlace. Pedir otro anula el anterior. Con correo configurado, el enlace
   * va directo a su dueño y el administrador ni lo ve.
   */
  async crearEnlaceAcceso(id: string, adminId: string): Promise<EnlaceCreado> {
    const usuario = await this.findOne(id);
    const token = crearTokenEnlace();
    const caduca = caducidadEnlace();
    await this.usuarioRepository.update(id, { enlaceHuella: huellaEnlace(token), enlaceCaduca: caduca });
    this.logger.log(`El administrador ${adminId} generó un enlace de acceso para el usuario ${id}`);
    if (!this.correo.activo) return { token, caduca: caduca.toISOString() };
    try {
      await this.correo.enviarEnlace(usuario, token, "alta", "48 horas");
    } catch {
      throw new BadGatewayException("No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.");
    }
    return { enviadoA: usuario.email, caduca: caduca.toISOString() };
  }

  async remove(id: string): Promise<{ message: string }> {
    const usuario = await this.usuarioRepository.findOne({ where: { id } });
    if (!usuario) {
      throw new NotFoundException(`Usuario con ID ${id} no encontrado`);
    }
    const ficha = await this.usuarioRepository.manager.findOne(Abogado, { where: { usuarioId: id }, select: { id: true } });
    if (ficha && (await tieneExpedientes(this.usuarioRepository.manager, ficha.id))) {
      throw new ConflictException(CUERPO_CON_EXPEDIENTES);
    }
    await this.usuarioRepository.remove(usuario);
    return { message: "Usuario eliminado exitosamente" };
  }

  /** Otra petición pudo tomar el mismo correo entre la comprobación y el guardado: 409 y no 500. */
  private async conEmailUnico<T>(guardar: () => Promise<T>): Promise<T> {
    try {
      return await guardar();
    } catch (error) {
      if (esViolacionUnica(error)) throw new ConflictException("El email ya está registrado");
      throw error;
    }
  }

  private async asegurarEmailLibre(
    email: string,
    idPropio?: string,
  ): Promise<void> {
    const existente = await this.usuarioRepository.findOne({
      where: { email },
    });
    if (existente && existente.id !== idPropio) {
      throw new ConflictException("El email ya está registrado");
    }
  }
}
