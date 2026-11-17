import { Injectable, NotFoundException } from "@nestjs/common";
import { InjectRepository } from "@nestjs/typeorm";
import { FindOptionsWhere, Repository } from "typeorm";
import { AreaDerecho } from "../../entities/area-derecho.entity";
import {
  CreateAreaDerechoDto,
  UpdateAreaDerechoDto,
} from "./dto/area-derecho.dto";

@Injectable()
export class AreasDerechoService {
  constructor(
    @InjectRepository(AreaDerecho)
    private readonly areaDerechoRepository: Repository<AreaDerecho>,
  ) {}

  create(dto: CreateAreaDerechoDto): Promise<AreaDerecho> {
    return this.areaDerechoRepository.save(
      this.areaDerechoRepository.create(dto),
    );
  }

  findAll(activo?: boolean): Promise<AreaDerecho[]> {
    const where: FindOptionsWhere<AreaDerecho> = {};
    if (activo !== undefined) where.activo = activo;
    return this.areaDerechoRepository.find({ where, order: { nombre: "ASC" } });
  }

  async findOne(id: string): Promise<AreaDerecho> {
    const area = await this.areaDerechoRepository.findOne({
      where: { id },
      relations: ["tiposCaso"],
    });
    if (!area) {
      throw new NotFoundException(`Área de derecho con ID ${id} no encontrada`);
    }
    return area;
  }

  async update(id: string, dto: UpdateAreaDerechoDto): Promise<AreaDerecho> {
    await this.findOne(id);
    await this.areaDerechoRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const area = await this.findOne(id);
    await this.areaDerechoRepository.remove(area);
    return { message: "Área de derecho eliminada exitosamente" };
  }
}
