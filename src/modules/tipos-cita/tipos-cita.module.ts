import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TipoCita } from '../../entities/tipo-cita.entity';
import { TiposCitaController } from './tipos-cita.controller';
import { TiposCitaService } from './tipos-cita.service';

@Module({
  imports: [TypeOrmModule.forFeature([TipoCita])],
  controllers: [TiposCitaController],
  providers: [TiposCitaService],
  exports: [TiposCitaService],
})
export class TiposCitaModule {}
