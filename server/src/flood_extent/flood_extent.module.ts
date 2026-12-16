import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';
import { FloodExtentController } from './flood_extent.controller.js';
import { FloodExtentService } from './flood_extent.service.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([FloodExtentEntity])],
  controllers: [FloodExtentController],
  providers: [FloodExtentService]
})
export class FloodExtentModule {}
