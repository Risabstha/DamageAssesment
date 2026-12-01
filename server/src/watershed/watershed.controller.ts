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
import { AuthGuard } from '../auth/guards/auth/auth.guard.js';
import type { AuthenticatedRequest } from '../auth/guards/auth/auth.guard.js';
import { AnalysisService } from './analysis.service.js';
import { UploadService } from './upload.service.js';
import { RiverStreamsService } from './river-streams.service.js';
import { ReportsService } from './reports.service.js';

@Controller('api/watershed')
export class WatershedController {
  constructor(
    private readonly analysis: AnalysisService,
    private readonly upload: UploadService,
    private readonly auth: AuthService,
    private readonly riverStreams: RiverStreamsService,
    private readonly reports: ReportsService,
  ) {}

  @Get('river-streams')
  streams(@Query('bbox') bbox: unknown) {
    return this.riverStreams.getStreams(bbox);
  }

  @Get('river-streams/:id/buffer')
  streamBuffer(@Param('id', ParseIntPipe) id: number, @Query('distance') distance: unknown) {
    return this.riverStreams.getBuffer(id, distance);
  }

  //? This NestJS server also uses Multer through NestJS’s FileInterceptor:
  @Post('analyze')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  async analyze(
    @Body() body: unknown,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Req() req: Request,
  ) {
    if (!body || typeof body !== 'object')
      throw new BadRequestException('Missing request body.');
    const name =
      'name' in body && typeof body.name === 'string'
        ? body.name.trim().slice(0, 200)
        : '';
    const boundaries = file
      ? this.upload.parse(file)
      : this.analysis.validateBoundaries('geometries' in body ? body.geometries : 'geometry' in body ? body.geometry : undefined);
    const geometry = this.analysis.intersection(boundaries);
    const { results, layers } = this.analysis.analyze(geometry);
    const geojson: unknown = JSON.parse(geometry.toJSON());
    const user = await this.auth.current(req);
    let report_id: number | null = null;
    if (user) {
      report_id = await this.reports.save(user.id, name, geojson, results, results.area_km2);
    }
    return { success: true, report_id, geometry: geojson, results, layers };
  }

  @Post('boundary')
  @UseInterceptors( 
    FileInterceptor('file', { limits: { fileSize: 20 * 1024 * 1024 } }),
  )
  boundary(@UploadedFile() file: Express.Multer.File | undefined) {
    if (!file) throw new BadRequestException('Upload a boundary file.');
    return { geometries: this.upload.parse(file).map(geometry => JSON.parse(geometry.toJSON()) as unknown) };
  }

  @Get('history/:page/:limit')
  @UseGuards(AuthGuard)
  history(
    @Req() req: AuthenticatedRequest,
    @Param('page', ParseIntPipe) page: number,
    @Param('limit', ParseIntPipe) limit: number,
  ) {
    return this.reports.history(req.user.id, page, limit);
  }

  @Get('report/:id')
  @UseGuards(AuthGuard)
  detail(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.reports.detail(req.user.id, id, req.user.public_id);
  }

  //? Building footprints and ward boundaries are not stored with reports; they are read again from the datasets.
  @Get('report/:id/layers')
  @UseGuards(AuthGuard)
  async layers(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    const geometry = await this.reports.geometry(req.user.id, id);
    return this.analysis.mapLayers(this.analysis.validate(geometry));
  }

  @Delete('report/:id')
  @UseGuards(AuthGuard)
  delete(@Req() req: AuthenticatedRequest, @Param('id', ParseIntPipe) id: number) {
    return this.reports.delete(req.user.id, id);
  }

  @Post('report/:id/rename')
  @UseGuards(AuthGuard)
  rename(
    @Req() req: AuthenticatedRequest,
    @Param('id', ParseIntPipe) id: number,
    @Body() body: unknown,
  ) {
    if (
      !body ||
      typeof body !== 'object' ||
      !('name' in body) ||
      typeof body.name !== 'string'
    )
      throw new BadRequestException('A report name is required.');
    const name = body.name.trim().slice(0, 200);
    return this.reports.rename(req.user.id, id, name);
  }
}
