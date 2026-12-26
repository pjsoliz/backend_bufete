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

  findAll(activo?: boolean, busqueda?: string): Promise<Abogado[]> {
    const base: FindOptionsWhere<Abogado> = {};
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

  /** Las citas de un abogado solo las ven él y el admin. */
  async findOneVisible(id: string, user: AuthUser): Promise<Abogado> {
    const abogado = await this.findOne(id);
    if (user.rol !== "admin" && abogado.id !== user.abogadoId) {
      abogado.citas = [];
    }
    return abogado;
  }

  async update(id: string, dto: UpdateAbogadoDto): Promise<Abogado> {
    await this.findOne(id);
    if (dto.usuarioId) {
      await this.asegurarUsuarioVinculable(dto.usuarioId, id);
    }
    await this.abogadoRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const abogado = await this.findOne(id);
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
