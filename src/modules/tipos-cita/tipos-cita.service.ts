import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, Repository } from 'typeorm';
import { TipoCita } from '../../entities/tipo-cita.entity';
import { CreateTipoCitaDto, UpdateTipoCitaDto } from './dto/tipo-cita.dto';

@Injectable()
export class TiposCitaService {
  constructor(
    @InjectRepository(TipoCita)
    private readonly tipoCitaRepository: Repository<TipoCita>,
  ) {}

  create(dto: CreateTipoCitaDto): Promise<TipoCita> {
    return this.tipoCitaRepository.save(this.tipoCitaRepository.create(dto));
  }

  findAll(activo?: boolean): Promise<TipoCita[]> {
    const where: FindOptionsWhere<TipoCita> = {};
    if (activo !== undefined) where.activo = activo;
    return this.tipoCitaRepository.find({ where, order: { nombre: 'ASC' } });
  }

  async findOne(id: string): Promise<TipoCita> {
    const tipoCita = await this.tipoCitaRepository.findOne({ where: { id } });
    if (!tipoCita) {
      throw new NotFoundException(`Tipo de cita con ID ${id} no encontrado`);
    }
    return tipoCita;
  }

  async update(id: string, dto: UpdateTipoCitaDto): Promise<TipoCita> {
    await this.findOne(id);
    await this.tipoCitaRepository.update(id, dto);
    return this.findOne(id);
  }

  async remove(id: string): Promise<{ message: string }> {
    const tipoCita = await this.findOne(id);
    await this.tipoCitaRepository.remove(tipoCita);
    return { message: 'Tipo de cita eliminado exitosamente' };
  }
}
