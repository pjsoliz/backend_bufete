import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TipoCaso } from '../../entities/tipo-caso.entity';
import { TiposCasoController } from './tipos-caso.controller';
import { TiposCasoService } from './tipos-caso.service';

@Module({
  imports: [TypeOrmModule.forFeature([TipoCaso])],
  controllers: [TiposCasoController],
  providers: [TiposCasoService],
  exports: [TiposCasoService],
})
export class TiposCasoModule {}
