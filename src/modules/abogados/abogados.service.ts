import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, Like, Repository } from "typeorm";
import { Abogado } from "../../entities/abogado.entity";
import { CreateAbogadoDto, UpdateAbogadoDto } from "./dto/abogado.dto";

@Injectable()
export class AbogadosService {
  constructor(
    @InjectRepository(Abogado)
    private readonly abogadoRepository: Repository<Abogado>,
  ) {}

  create(dto: CreateAbogadoDto): Promise<Abogado> {
    return this.abogadoRepository.save(this.abogadoRepository.create(dto));
  }

  findAll(activo?: boolean, busqueda?: string): Promise<Abogado[]> {
    const base: FindOptionsWhere<Abogado> = {};
    if (activo !== undefined) base.activo = activo;

    const where: FindOptionsWhere<Abogado> | FindOptionsWhere<Abogado>[] =
      busqueda
        ? [
            { ...base, nombre: Like(`%${busqueda}%`) },
            { ...base, especialidad: Like(`%${busqueda}%`) },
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

  async update(id: string, dto: UpdateAbogadoDto): Promise<Abogado> {
    await this.findOne(id);
    await this.abogadoRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const abogado = await this.findOne(id);
    await this.abogadoRepository.remove(abogado);
    return { message: "Abogado eliminado exitosamente" };
  }
}
