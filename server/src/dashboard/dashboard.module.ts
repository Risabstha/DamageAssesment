import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module.js';
import { UserEntity } from '../database/entities/user.entity.js';
import { ReportEntity } from '../database/entities/report.entity.js';
import { RoleEntity } from '../database/entities/role.entity.js';
import { DashboardController } from './dashboard.controller.js';
import { DashboardService } from './dashboard.service.js';
import { DashboardRepository } from './dashboard.repository.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([UserEntity, ReportEntity, RoleEntity])],
  controllers: [DashboardController],
  providers: [DashboardService, DashboardRepository]
})
export class DashboardModule {}
