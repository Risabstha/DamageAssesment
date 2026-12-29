import { Module } from '@nestjs/common';
import { StationController, StationManagementController } from './station.controller.js';
import { StationService } from './station.service.js';
import { StationRepository } from './station.repository.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { DhmHydrologyStation } from '../database/entities/dhm_hydrology_station.entity.js';
import { AuthModule } from '../auth/auth.module.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([DhmHydrologyStation])],
  controllers: [StationController, StationManagementController],
  providers: [StationService, StationRepository]
})
export class StationModule {}
