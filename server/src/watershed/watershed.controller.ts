import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Request } from 'express';
import { AuthService } from '../auth/auth.service.js';
import { AuthGuard } from '../common/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../common/guards/auth/auth.guard.js';
import { AnalysisService } from './analysis.service.js';
import { UploadService } from './upload.service.js';
import { RiverStreamsService } from './river-streams.service.js';
import { ReportsService } from './reports.service.js';
import {
  AnalysisInputPipe,
  HistoryParamsPipe,
  RenameReportPipe,
} from './report.pipes.js';
import type {
  AnalysisInput,
  HistoryInput,
  RenameInput,
} from './report.pipes.js';

@Controller('api/watershed')
export class WatershedController {
  constructor(
    private readonly analysis: AnalysisService,
    private readonly upload: UploadService,
    private readonly auth: AuthService,
    private readonly riverStreams: RiverStreamsService,
    private readonly reports: ReportsService,
  ) {}

  //? bbox here is the bounding box of viewport in the format [east, west, north, south]
  @Get('river-streams')
  streams(@Query('bbox') bbox: unknown) {
    return this.riverStreams.getStreams(bbox);
  }

  @Post('river-streams/buffer')
  streamsBuffer(@Body() body: unknown) {
    if (!body || typeof body !== 'object' || !('stream_ids' in body) || !('distance' in body))
      throw new BadRequestException('Provide river stream IDs and a buffer distance.');
    return this.riverStreams.getBuffers(body.stream_ids, body.distance);
  }

  @Get('river-streams/:id/buffer')
  streamBuffer(
    @Param('id', ParseIntPipe) id: number,
    @Query('distance') distance: unknown,
  ) {
    return this.riverStreams.getBuffer(id, distance);
  }

  //? This NestJS server also uses Multer through NestJS’s FileInterceptor:
  @Post('analyze')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  async analyze(
    @Body(AnalysisInputPipe) body: AnalysisInput,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    const boundaries = file
      ? this.upload.parse(file)
      : this.analysis.validateBoundaries(body.boundary);
    const geometry = this.analysis.intersection(boundaries); //* Gets geoJson with "geometry" (contains the co-ordinates) and "name" (contains the name of file) properties
    const { results, layers } = this.analysis.analyze(geometry);
    const geojson: unknown = JSON.parse(geometry.toJSON());
    const user = await this.auth.current(req);
    let report_id: number | null = null;
    let report_public_id: string | null = null;
    if (user) {
      const report = await this.reports.save(
        user.id,
        body.name,
        geojson,
        results,
        results.area_km2,
      );
      report_id = report.id;
      report_public_id = report.public_id;
    }
    return {
      success: true,
      report_id,
      report_public_id,
      geometry: geojson,
      results,
      layers,
    };
  }

  @Post('boundary')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  boundary(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Upload a boundary file.');
    return {
      geometries: this.upload
        .parse(file)
        .map((geometry) => JSON.parse(geometry.toJSON()) as unknown),
    };
  }

  @Get('history/:page/:limit')
  @UseGuards(AuthGuard)
  history(
    @Req() req: AuthenticatedRequest,
    @Param(HistoryParamsPipe) { page, limit }: HistoryInput,
  ) {
    return this.reports.history(req.user.id, page, limit);
  }

  @Get('report/:id')
  @UseGuards(AuthGuard)
  detail(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reports.detail(req.user.id, id, req.user.public_id);
  }

  //? Building footprints and ward boundaries are not stored with reports; they are read again from the datasets.
  @Get('report/:id/layers')
  @UseGuards(AuthGuard)
  async layers(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    const geometry = await this.reports.geometry(req.user.id, id);
    return this.analysis.mapLayers(this.analysis.validate(geometry));
  }

  @Delete('report/:id')
  @UseGuards(AuthGuard)
  delete(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
  ) {
    return this.reports.delete(req.user.id, id);
  }

  @Post('report/:id/rename')
  @UseGuards(AuthGuard)
  rename(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body(RenameReportPipe) { name }: RenameInput,
  ) {
    return this.reports.rename(req.user.id, id, name);
  }
}
