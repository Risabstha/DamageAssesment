import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { FloodExtentEntity } from '../database/entities/flood_extent.entity.js';
import { FloodExtentController, FloodResultController } from './flood_extent.controller.js';
import { FloodExtentService } from './flood_extent.service.js';
import { FloodExtentRepository } from './flood_extent.repository.js';
import { FloodUploadInterceptor } from './flood_extent.upload.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([FloodExtentEntity])],
  controllers: [FloodExtentController, FloodResultController],
  providers: [FloodExtentService, FloodExtentRepository, FloodUploadInterceptor]
})
export class FloodExtentModule {}
