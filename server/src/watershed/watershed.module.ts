import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module.js';
import { AnalysisService } from './analysis.service.js';
import { LayerProcessService } from './layer-process.service.js';
import { RiverStreamsService } from './river-streams.service.js';
import { UploadService } from './upload.service.js';
import { WatershedController } from './watershed.controller.js';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ReportEntity } from '../database/entities/report.entity.js';
import { ReportsService } from './reports.service.js';
import { WatershedRepository } from './watershed.respository.js';

@Module({
  imports: [AuthModule, TypeOrmModule.forFeature([ReportEntity])],
  controllers: [WatershedController],
  providers: [
    AnalysisService,
    LayerProcessService,
    UploadService,
    RiverStreamsService,
    ReportsService,
    WatershedRepository,
  ],
})
export class WatershedModule {}
