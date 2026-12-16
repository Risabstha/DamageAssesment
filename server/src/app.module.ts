import { Module } from '@nestjs/common';
import { AppController } from './app.controller.js';
import { AppService } from './app.service.js';
import { WatershedModule } from './watershed/watershed.module.js';
import { AuthModule } from './auth/auth.module.js';
import { DatabaseModule } from './database/database.module.js';
import { UserModule } from './user/user.module.js';
import { ScheduleModule } from '@nestjs/schedule';
import { StationModule } from './station/station.module.js';
import { LoggerMiddleware } from './common/middleware/logger/logger.middleware.js';
import { DashboardModule } from './dashboard/dashboard.module.js';
import { FloodExtentModule } from './flood_extent/flood_extent.module.js';

@Module({
  imports: [ScheduleModule.forRoot(), DatabaseModule, WatershedModule, AuthModule, UserModule, StationModule, DashboardModule, FloodExtentModule],
  controllers: [AppController],
  providers: [AppService, LoggerMiddleware],
})
export class AppModule {}
