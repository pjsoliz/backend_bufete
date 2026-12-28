import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, ILike, Repository } from "typeorm";
import { patronContiene } from "../../common/utils/like";
import { AuthUser } from "../../auth/auth.types";
import { Usuario } from "../../entities/usuario.entity";
import { Abogado } from "../../entities/abogado.entity";
import { CreateAbogadoDto, UpdateAbogadoDto } from "./dto/abogado.dto";
import { CUERPO_CON_EXPEDIENTES, tieneExpedientes } from "../../common/utils/expedientes";

@Injectable()
export class AbogadosService {
  constructor(
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
    @InjectRepository(Usuario)
    private readonly usuarioRepository: Repository<Usuario>,
  ) {}

  async create(dto: CreateAbogadoDto): Promise<Abogado> {
    if (dto.usuarioId) {
      await this.asegurarUsuarioVinculable(dto.usuarioId);
    }
    return this.abogadoRepository.save(this.abogadoRepository.create(dto));
  }

  async findAll(user: AuthUser, activo?: boolean, busqueda?: string): Promise<Abogado[]> {
    const base: FindOptionsWhere<Abogado> = {};
    if (user.rol !== "admin") {
      if (!user.abogadoId) return [];
      base.id = user.abogadoId;
    }
    if (activo !== undefined) base.activo = activo;

    const where: FindOptionsWhere<Abogado> | FindOptionsWhere<Abogado>[] =
      busqueda
        ? [
            { ...base, nombre: ILike(patronContiene(busqueda)) },
            { ...base, especialidad: ILike(patronContiene(busqueda)) },
          ]
        : base;

    return this.abogadoRepository.find({
      where,
      relations: ["oficina"],
      order: { nombre: "ASC" },
    });
  }

  async findOne(id: string): Promise<Abogado> {
    const abogado = await this.abogadoRepository.findOne({
      where: { id },
      relations: ["oficina", "citas"],
    });
    if (!abogado) {
      throw new NotFoundException(`Abogado con ID ${id} no encontrado`);
    }
    return abogado;
  }

  /** Un abogado solo ve su ficha (404 en las demás). El admin ve las fichas, pero nunca sus citas. */
  async findOneVisible(id: string, user: AuthUser): Promise<Abogado> {
    if (user.rol !== "admin" && id !== user.abogadoId) {
      throw new NotFoundException(`Abogado con ID ${id} no encontrado`);
    }
    const abogado = await this.findOne(id);
    if (user.rol === "admin") abogado.citas = [];
    return abogado;
  }

  async update(id: string, dto: UpdateAbogadoDto): Promise<Abogado> {
    const actual = await this.findOne(id);
    // Pasar una ficha a otra cuenta entregaría sus expedientes: una vez vinculada no se mueve.
    if (actual.usuarioId && dto.usuarioId !== undefined && dto.usuarioId !== actual.usuarioId) {
      throw new ConflictException({
        statusCode: 409,
        error: "Conflict",
        codigo: "ficha_vinculada",
        message: "Esta ficha ya pertenece a una cuenta y no se puede pasar a otra",
      });
    }
    if (dto.usuarioId) {
      await this.asegurarUsuarioVinculable(dto.usuarioId, id);
    }
    await this.abogadoRepository.update(id, dto);
    const abogado = await this.findOne(id);
    abogado.citas = [];
    return abogado;
  }

  async remove(id: string): Promise<{ message: string }> {
    const abogado = await this.findOne(id);
    if (await tieneExpedientes(this.abogadoRepository.manager, id)) throw new ConflictException(CUERPO_CON_EXPEDIENTES);
    await this.abogadoRepository.remove(abogado);
    return { message: "Abogado eliminado exitosamente" };
  }

  private async asegurarUsuarioVinculable(
    usuarioId: string,
    abogadoId?: string,
  ): Promise<void> {
    const usuario = await this.usuarioRepository.findOne({
      where: { id: usuarioId },
    });
    if (!usuario) {
      throw new NotFoundException("Usuario no encontrado");
    }
    if (usuario.rol !== "abogado") {
      throw new BadRequestException(
        "Solo se puede vincular un usuario con rol abogado",
      );
    }
    const vinculado = await this.abogadoRepository.findOne({
      where: { usuarioId },
    });
    if (vinculado && vinculado.id !== abogadoId) {
      throw new ConflictException(
        "Ese usuario ya está vinculado a otro abogado",
      );
    }
  }
}
